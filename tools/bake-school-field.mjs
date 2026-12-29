// One approximately half-metre voxel holds two diffuse irradiances and their horizontal first moment.
// Static blockers only. A moving desk, door, student or locker leaf never leaves a shadow.
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {deflateSync} from 'node:zlib';
import {BufferGeometry, DoubleSide, Float32BufferAttribute, Ray, Vector3} from 'three';
import {MeshBVH} from 'three-mesh-bvh';
import {loadMapCollision} from './check_map_geometry.js';
import {corridorFixtureMaterial} from '../corridor-lights.js';

const v107 = process.argv.includes('--v107');
const rc07 = v107 || process.argv.includes('--rc07');
const dist = new URL(rc07 ? '../dist/room-305/' : '../dist/', import.meta.url);
const {geometry} = JSON.parse(await readFile(new URL(v107 ? 'school-v107.json' : 'school-map.json',dist)));
const bytes = await readFile(new URL(geometry.url, dist));
if (createHash('sha256').update(bytes).digest('hex') !== geometry.sha256) throw Error('Unexpected map digest');
const {meshes} = await loadMapCollision(bytes, {extended:true});
const fixed = /^(wall_|column_|floor_f|room_|stair$|stair_107|granite$|brick_nis|ceiling|window_frame|locker_steel|plenum|f3_lino|V74 • Белые стены зала|granite_tile|roof$)/;
const positions = [], sources = [];
for (const {geometry:g, material:m, matrixWorld} of meshes) {
  const lamp = corridorFixtureMaterial(m.name);
  const soloWall = v107 && /^101 • (Кремовая штукатурка|Жёлтая стена|Нефрит)$/.test(m.name);
  if (!lamp && !fixed.test(m.name) && !soloWall) continue;
  const pts = Array.from({length:g.attributes.position.count}, (_,i) =>
    new Vector3().fromBufferAttribute(g.attributes.position,i).applyMatrix4(matrixWorld));
  const idx = g.index?.array ?? pts.map((_,i)=>i);
  if (!lamp) {
    for (const i of idx) positions.push(pts[i].x, pts[i].y, pts[i].z);
    continue;
  }
  // Packed GLB primitives often contain a whole floor's worth of lamps. Find
  // connected patches, then weld the opposite faces of the same diffuser below.
  const groups = pts.map((_,i)=>i);
  const root = i => groups[i] === i ? i : (groups[i] = root(groups[i]));
  for(let i=0;i<idx.length;i+=3) {
    groups[root(idx[i+1])] = root(idx[i]);
    groups[root(idx[i+2])] = root(idx[i]);
  }
  for(const id of new Set(groups.map((_,i)=>root(i)))) {
    const patch = pts.filter((_,i)=>root(i)===id);
    const center = patch.reduce((s,p)=>s.add(p),new Vector3()).divideScalar(patch.length);
    if (center.y < 2 || sources.some(l => l.p.distanceToSquared(center) < .45**2)) continue;
    sources.push({p:center, power:m.name.endsWith('off') ? .86 : 1, warm:false});
  }
}
const lamps = JSON.parse(await readFile(new URL('atrium-lamps.json',dist)));
for(let i=0;i<lamps.length;i+=3) sources.push({p:new Vector3().fromArray(lamps,i),power:.095,warm:true});
const geo = new BufferGeometry();
geo.setAttribute('position',new Float32BufferAttribute(positions,3));
const bvh = new MeshBVH(geo), ray = new Ray();
const width=256, height=192, layers=24, stride=width*height;
const out = Buffer.alloc(stride*layers*4);
let hits=0, visible=0;
const clamp = n => Math.max(0,Math.min(255,Math.round(n)));
for(let z=0;z<height;z++) for(let x=0;x<width;x++){
  const wx=(x+.5)*.55, wz=(z+.5)*.5;
  const tall=wx<36 && wz>69 || wx>117 && wz>74;
  const range=tall ? 12 : 6;
  const nearby=sources.filter(({p})=>(p.x-wx)**2+(p.z-wz)**2 < range*range);
  if (!nearby.length) continue;
  for(let y=0;y<layers;y++){
    const wy=(y+.5)*.5;
    let cool=0,warm=0,dx=0,dz=0;
    for(const {p,power,warm:bulb} of nearby){
      const v=p.y-wy;
      if(!bulb && (v<-.18 || v>range))continue;
      ray.origin.set(wx,wy,wz);
      ray.direction.subVectors(p,ray.origin);
      const d=ray.direction.length();
      if(d>range || d<.001)continue;
      ray.direction.divideScalar(d);
      const falloff=Math.max(0,1-d*d/(range*range));
      const flux=power * (tall ? 3 : 1) * falloff*falloff * (bulb ? .72 : .32+.68*Math.max(0,v/d)) / (1.25+d*d);
      if (flux<.0015) continue;
      if(bvh.raycastFirst(ray,DoubleSide,.015,d-.10)){hits++;continue}
      visible++;
      if (bulb) warm+=flux; else cool+=flux;
      dx+=flux*ray.direction.x; dz+=flux*ray.direction.z;
    }
    const total=cool+warm;
    if(!total)continue;
    const start=4*(stride*y+z*width+x);
    out[start]=clamp(230*Math.sqrt(cool));
    out[start+1]=clamp(230*Math.sqrt(warm));
    out[start+2]=clamp(128+126*dx/total);
    out[start+3]=clamp(128+126*dz/total);
  }
}
// Empty samples carry a neutral direction too, to avoid tinting silhouettes along a cell boundary.
for(let i=0;i<out.length;i+=4) if(!out[i]&&!out[i+1]) out[i+2]=out[i+3]=128;
const packed=deflateSync(out,{level:9});
const file=new URL('school-field-'+geometry.sha256.slice(0,16)+(rc07 ? '-r2' : '')+'.bin',dist);
if(process.argv.includes('--check')) {
  if(!packed.equals(await readFile(file)))throw Error('Stale light field');
} else await writeFile(file,packed);
console.log({sources:sources.length,bulbs:lamps.length/3,hits,visible,bytes:packed.length});
for(const [x,y,z] of [[86,5,41],[90,4,45],[72,4,39],[82,5,31],[71,1,45],[71,5,32],[22,4,31]]) {
  const i=4*(stride*y*2+z*2*width+Math.floor(x/.55));
  console.log([x,y,z],Array.from(out.subarray(i,i+4)));
}
