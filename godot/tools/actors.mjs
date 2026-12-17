// Decode meshopt streams without requantizing the skin or resampling animations.
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {MeshoptDecoder} from 'meshoptimizer';
const out = new URL('../assets/generated/', import.meta.url);
const source = new URL('../../dist/', import.meta.url);
await mkdir(out,{recursive:true});
await MeshoptDecoder.ready;
const pins = {
  'characters/student-v3.glb':'4f70cc72f537a2923afdd96562005a3d399328b3907a682cdd5a08728c1e45bb',
  'characters/unknown-student-noir-v1.glb':'a657b52ed2d93692fb275b7d0f3f78a33e388021e1d0ede3c2eed66df272a9fd',
  'characters/hall-monitor-v1.glb':'45e51c37e99dbcda0ddc98a57ce215abd2f8264271d589f33c861c37949f0d8b',
  'audio/foley.mp3':'b3a9f39d7d6b635cc53e006626c13de7ec453f6afbcc73b6d693af92c0aa67fb',
  'audio/after-hours-air-109c39ab.mp3':'109c39ab35087824082ed272dcc43e7efac72c0a91d68bd60d4f4cc08541f3a6',
};
function unpack(bytes, greenTie = false) {
  const length=bytes.readUInt32LE(12);
  const gltf=JSON.parse(bytes.subarray(20,20+length));
  if(!gltf.skins.length)throw Error('Missing skin');
  if(!gltf.extensionsRequired?.includes('EXT_meshopt_compression'))return bytes;
  const binary=bytes.subarray(28+length);
  const chunks=[];
  let cursor=0;
  for(const view of gltf.bufferViews){
    const ext=view.extensions?.EXT_meshopt_compression;
    let data;
    if(ext){
      data=Buffer.alloc(ext.count*ext.byteStride);
      const start=ext.byteOffset??0;
      MeshoptDecoder.decodeGltfBuffer(data,ext.count,ext.byteStride,binary.subarray(start,start+ext.byteLength),ext.mode,ext.filter);
      delete view.extensions.EXT_meshopt_compression;
      if(!Object.keys(view.extensions).length)delete view.extensions;
    }else{
      const start=view.byteOffset??0;
      data=binary.subarray(start,start+view.byteLength);
    }
    if(data.length!==view.byteLength)throw Error('Invalid buffer view');
    view.buffer=0;
    view.byteOffset=cursor;
    const padding=(4-data.length%4)%4;
    chunks.push(data,Buffer.alloc(padding));
    cursor+=data.length+padding;
  }
  // The exporter folded each mesh's uniform scale/offset into its skin.
  // Bake that same transform into positions and remove it from inverse binds
  // to keep metre-sized mesh bounds, skinning and culling in agreement.
  const decoded=Buffer.concat(chunks);
  if (greenTie) {
    const primitives = gltf.meshes.flatMap(mesh => mesh.primitives);
    const ties = primitives.filter(primitive => gltf.materials[primitive.material].name === 'tie');
    if (ties.length !== 1) throw Error('Expected one Student v3 green-tie surface');
    const index = ties[0].attributes.COLOR_0;
    if (primitives.filter(primitive => primitive.attributes.COLOR_0 === index).length !== 1) throw Error('Tie vertex colors must not be shared');
    const color = gltf.accessors[index], view = gltf.bufferViews[color.bufferView];
    if (color.type !== 'VEC4' || color.componentType !== 5121 || !color.normalized) throw Error('Student v3 tie color layout changed');
    let green = 0;
    for (let i = 0; i < color.count; i++) {
      const offset = view.byteOffset + (color.byteOffset ?? 0) + i * (view.byteStride ?? 4);
      const rgb = [decoded[offset], decoded[offset+1], decoded[offset+2]];
      const light = Math.max(...rgb), dark = Math.min(...rgb);
      const t = Math.min(1, Math.max(0, ((light-dark)/Math.max(light,1)-.04)/.22));
      const mix = t*t*(3-2*t);
      [0.075,0.66,0.29].forEach((dye,channel) => {
        const value = Math.round(rgb[channel] * (1-mix) + light*dye*mix);
        decoded[offset+channel] = value;
      });
      if (decoded[offset+1] > decoded[offset]+2 && decoded[offset+1] > decoded[offset+2]+2) green++;
    }
    if (green < 20) throw Error('Expected visibly green Student v3 tie data');
    // `decoded` is a joined copy used by later transforms; replace the chunks
    // rather than modifying the pinned source GLB.
    chunks.splice(0,chunks.length,decoded);
  }
  const sizes={5120:1,5121:1,5122:2,5123:2,5126:4};
  const readers={5120:'readInt8',5121:'readUInt8',5122:'readInt16LE',5123:'readUInt16LE',5126:'readFloatLE'};
  function expand(index,transform){
    const a=gltf.accessors[index], view=gltf.bufferViews[a.bufferView];
    const n={VEC3:3,VEC4:4,MAT4:16}[a.type];
    const size=sizes[a.componentType], stride=view.byteStride??size*n;
    const result=Buffer.alloc(a.count*n*4);
    const lo=Array(n).fill(Infinity),hi=Array(n).fill(-Infinity);
    for(let i=0;i<a.count;i++){
      const vals=Array.from({length:n},(_,j)=>{
        const v=decoded[readers[a.componentType]](view.byteOffset+(a.byteOffset??0)+i*stride+j*size);
        return a.normalized?Math.max(-1,v/({5120:127,5121:255,5122:32767,5123:65535}[a.componentType])):v;
      });
      transform(vals).forEach((v,j)=>{
        result.writeFloatLE(v,(i*n+j)*4);lo[j]=Math.min(lo[j],v);hi[j]=Math.max(hi[j],v);
      });
    }
    if(a.min){a.min=lo;a.max=hi;}
    a.componentType=5126;delete a.normalized;a.byteOffset=0;
    a.bufferView=gltf.bufferViews.push({buffer:0,byteOffset:cursor,byteLength:result.length})-1;
    cursor+=result.length;chunks.push(result);
  }
  const processed=new Set();
  for(const node of gltf.nodes.filter(n=>n.mesh!==undefined)){
    const offset=node.translation??[0,0,0],scale=node.scale??[1,1,1];
    if(node.skin===undefined||node.rotation||scale.some(s=>s!==scale[0]))throw Error('Unrecognised skin transform');
    for(const primitive of gltf.meshes[node.mesh].primitives){
      const {POSITION:p,NORMAL:n}=primitive.attributes;
      if(!processed.has(p))expand(p,v=>v.map((x,i)=>x*scale[i]+offset[i]));
      if(!processed.has(n))expand(n,v=>v.map(x=>x/(Math.hypot(...v)||1)));
      processed.add(p);processed.add(n);
    }
    const ibm=gltf.skins[node.skin].inverseBindMatrices;
    if(!processed.has(ibm))expand(ibm,m=>{
      for(let row=0;row<4;row++)for(let col=0;col<3;col++){
        m[4*col+row]/=scale[col];
        m[12+row]-=m[4*col+row]*offset[col];
      }
      return m;
    });
    processed.add(ibm);
    delete node.translation;delete node.scale;
  }
  gltf.buffers=[{byteLength:cursor}];
  for(const tag of ['extensionsUsed','extensionsRequired'])gltf[tag]=gltf[tag].filter(t=>!['EXT_meshopt_compression','KHR_mesh_quantization'].includes(t));
  const json=Buffer.from(JSON.stringify(gltf));
  const size=(json.length+3)&~3;
  const header=Buffer.alloc(28+size,32);
  header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(header.length+cursor,8);
  header.writeUInt32LE(size,12);header.write('JSON',16);json.copy(header,20);
  header.writeUInt32LE(cursor,size+20);header.writeUInt32LE(0x004e4942,size+24);
  return Buffer.concat([header,...chunks]);
}
for(const [file,hash] of Object.entries(pins)){
  const bytes=await readFile(new URL(file,source));
  if(createHash('sha256').update(bytes).digest('hex')!==hash)throw Error('Asset revision mismatch: '+file);
  await writeFile(new URL(file.split('/').pop(),out),file.endsWith('.glb')?unpack(bytes,file.endsWith('/student-v3.glb')):bytes);
}
// Reuse the supplied Living School paths, including the distressed wordmark.
const page=await readFile(new URL('welcome.html',source),'utf8');
const logo=page.split('--face:url("data:image/svg+xml,')[1].split('"')[0];
await writeFile(new URL('nis.svg',out),decodeURIComponent(logo).replace('<svg ','<svg width="1050" height="220" ').replace('fill="black"','fill="#f4f1e5"'));
for(let i=0;i<5;i++){
  const encoded=page.split('.mode[data-mode="'+i+'"]{--glyph:url("data:image/svg+xml,')[1].split('"')[0];
  await writeFile(new URL('mode'+i+'.svg',out),decodeURIComponent(encoded).replaceAll('fill="black"','fill="white"').replace('<svg ','<svg width="48" height="48" '));
}
console.log('NIS Files — verified 3 rigs, 2 CC0 audio sources, Living School UI');

// The five original menu sets have their own origin, lights and camera rails.
import {gunzipSync,deflateSync} from 'node:zlib';
import {prepareSoftLight} from './living-bake.mjs';
const shots=JSON.parse(page.match(/shots = (\[\{ "start": .+\]);/)[1]);
for(const match of page.matchAll(/id="living-geometry-(\d)"[^>]*>([^<]*)</g)){
  const i=Number(match[1]), source=Buffer.from(match[2],'base64');
  const bytes=source[0]===31?gunzipSync(source):source;
  const n=bytes.readUInt32LE(0),count=bytes.readUInt32LE(4),solid=bytes.readUInt32LE(8);
  if(bytes.readUInt32LE(12)!==i||bytes.length!==16+n*16+count*4)throw Error('Living School geometry mismatch');
  const view=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length);
  prepareSoftLight(view,n,i,shots);
  const baked=Buffer.from(view), stream=Buffer.alloc(n*16+4*count);
  for(let v=0;v<n;v++){
    const start=16+16*v;
    baked.copy(stream,12*v,start,start+12);
    baked.copy(stream,12*n+4*v,start+12,start+16);
  }
  for(let j=0;j<count;j+=3)for(let k=0;k<3;k++){
    stream.writeUInt32LE(bytes.readUInt32LE(16+16*n+4*(j+[0,2,1][k])),16*n+(j+k)*4);
  }
  Object.assign(shots[i],{n,solid,count,bytes:stream.length});
  await writeFile(new URL('view'+i+'.bin',out),deflateSync(stream));
}
if(shots.length!==5||shots.some(s=>!s.bytes))throw Error('Missing Living School view');
await writeFile(new URL('views.json',out),JSON.stringify(shots));
