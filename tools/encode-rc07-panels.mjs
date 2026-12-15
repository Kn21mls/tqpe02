// Offline authoring utility. From the checkout: node tools/encode-rc07-panels.mjs --check
// To regenerate, pass an explicit output PNG path instead. Requires Python 3 + Pillow.
// Extract only the horizontal emitting triangles of the hash-pinned game asset.
// No Blender inputs, fixture coordinates on disk, network calls or edited model.
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Vector3} from 'three';
import {loadMapCollision} from './check_map_geometry.js';
import {corridorFixtureMaterial} from '../corridor-lights.js';

const root=new URL('../',import.meta.url);
const fromRoot=file=>new URL(file,root);
const sha=data=>createHash('sha256').update(data).digest('hex');
const argument=process.argv[2]??'--check';
const dest=fromRoot('dist/room-305/night-panels.png');
const expected='dd9b24c8d628e0aac8775b1f3d6ed13881e957d46869c39babedc2abccd8f5da';
const source=Buffer.concat(await Promise.all([0,1].map(i=>readFile(fromRoot('preview-assets/room-305/school.glb.part'+i)))));
if(sha(source)!==expected)throw Error('Unexpected RC07 asset');
const {meshes}=await loadMapCollision(source,{extended:true});
const a=new Vector3(),b=new Vector3(),c=new Vector3(),ab=new Vector3(),ac=new Vector3();
const faces=[];
for(const {material,geometry,matrixWorld} of meshes) {
  // Match the runtime circuit (including authored *_off panels lit by
  // finishSurfaces). Exclude the separately switched Room 305 circuit.
  if(!corridorFixtureMaterial(material.name))continue;
  const pos=geometry.attributes.position,indices=geometry.index?.array;
  const point=(v,i)=>v.fromBufferAttribute(pos,indices ? indices[i] : i).applyMatrix4(matrixWorld);
  for(let i=0,end=indices?.length??pos.count;i<end;i+=3) {
    point(a,i);point(b,i+1);point(c,i+2);
    ab.subVectors(b,a).cross(ac.subVectors(c,a));
    const twiceArea=ab.length();
    if(twiceArea<1e-5 || Math.abs(ab.y)<=.70*twiceArea || (a.y+b.y+c.y)/3<2)continue;
    faces.push([a.toArray(),b.toArray(),c.toArray()]);
  }
}
if(!faces.length)throw Error('No RC07 panel faces');
const encode=String.raw`
import io,json,sys
from PIL import Image,ImageDraw,ImageFilter,ImageChops
# Match runtime panelLayer and the 3x2 atlas from encode_night_panels.py.
planes=(3.,6.6,6.8,7.9,9.35,11.)
W,H=640,480
panels=[Image.new('L',(W,H)) for _ in planes]
drawers=[ImageDraw.Draw(panel) for panel in panels]
for triangle in json.load(sys.stdin):
    y=sum(v[1] for v in triangle)/3.
    layer=min(range(len(planes)),key=lambda i:abs(planes[i]-y))
    points=[((x-4)*5,z*5) for x,_,z in triangle]
    drawers[layer].polygon(points,fill=255)
atlas=Image.new('RGB',(W*3,H*2))
for i,panel in enumerate(panels):
    blur=panel.filter(ImageFilter.GaussianBlur(2.2))
    atlas.paste(Image.merge('RGB',(panel,blur,blur)),(i%3*W,i//3*H))
if sys.argv[1]=='--check':
    original=Image.open(sys.argv[2])
    if original.size!=atlas.size or original.mode!='RGB' or ImageChops.difference(original,atlas).getbbox():
        raise SystemExit('Stale RC07 panel atlas')
else:
    out=io.BytesIO()
    atlas.save(out,format='PNG',optimize=True)
    sys.stdout.buffer.write(out.getvalue())
`;
const result=spawnSync('python3',['-B','-c',encode,argument,fileURLToPath(dest)],{
  input:JSON.stringify(faces),maxBuffer:4*1024*1024,
});
if(result.error)throw result.error;
if(result.status!==0)throw Error(result.stderr.toString().trim()||'Atlas generation failed');
if(argument!=='--check') {
  if(!argument.toLowerCase().endsWith('.png'))throw Error('Expected output path ending in .png');
  await writeFile(argument,result.stdout);
}
const payload=argument==='--check'?await readFile(dest):result.stdout;
console.log(JSON.stringify({triangles:faces.length,bytes:payload.length,sha256:sha(payload)}));
