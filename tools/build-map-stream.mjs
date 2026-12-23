import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {gzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {Box3, Matrix4, Texture} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {schoolStreamIndex, validateStreamingPlan} from '../streaming-plan.js';
import {partBytes} from '../rc07-transfer.js';

const jsonTag = 0x4e4f534a, binTag = 0x004e4942;
const sha = value => createHash('sha256').update(value).digest('hex');
const align = n => Math.ceil(n / 4) * 4;
const ext = {'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};

export function readStreamGlb(input) {
  if (input.length < 28 || input.toString('ascii',0,4)!=='glTF' ||
      input.readUInt32LE(4)!==2 || input.readUInt32LE(8)!==input.length ||
      input.readUInt32LE(16)!==jsonTag) throw Error('Invalid map GLB');
  const j=input.readUInt32LE(12)+20;
  if (j+8>input.length || input.readUInt32LE(j+4)!==binTag ||
      input.readUInt32LE(j)+j+8!==input.length) throw Error('Invalid map BIN chunk');
  return {gltf:JSON.parse(input.toString('utf8',20,j)),bin:input.subarray(j+8)};
}

export function writeGlb(gltf,bin) {
  const json=Buffer.from(JSON.stringify(gltf)), j=align(json.length);
  const output=Buffer.alloc(28+j+align(bin.length));
  output.write('glTF');
  output.writeUInt32LE(2,4);
  output.writeUInt32LE(output.length,8);
  output.writeUInt32LE(j,12);
  output.writeUInt32LE(jsonTag,16);
  output.fill(0x20,20,20+j);
  json.copy(output,20);
  output.writeUInt32LE(align(bin.length),20+j);
  output.writeUInt32LE(binTag,24+j);
  bin.copy(output,28+j);
  return output;
}

function bufferBytes(bin,reference) {
  if (!reference) throw Error('Missing embedded map view');
  const start=reference.byteOffset??0, length=reference.byteLength;
  if (reference.buffer!==0 || !Number.isSafeInteger(start) || !Number.isSafeInteger(length) ||
      start<0 || length<1 || start+length>bin.length) throw Error('Invalid embedded map range');
  return bin.subarray(start,start+length);
}

function visitMaterialImages(material,gltf,collect) {
  const visit=node => {
    if (!node || typeof node!=='object') return;
    for (const [key,value] of Object.entries(node)) {
      if (key.endsWith('Texture') && Number.isInteger(value?.index)) {
        const src=gltf.textures[value.index]?.source;
        if (!Number.isInteger(src) || !gltf.images[src]) throw Error('Unknown map texture source');
        collect(src,key);
      } else visit(value);
    }
  };
  visit(material);
}

export function preservedImages(gltf) {
  const preserve=new Set();
  for (const material of gltf.materials) visitMaterialImages(material,gltf,(src,key) => {
    if ((material.alphaMode && material.alphaMode!=='OPAQUE') || key!=='baseColorTexture') preserve.add(src);
  });
  return preserve;
}

// Keep original materials, render attributes, accessor IDs and all meshopt
// payloads precise. Only unused image views move; bufferView IDs require remap.
export function partitionMapImages(input,previews) {
  const {gltf,bin}=readStreamGlb(input);
  if (!gltf.buffers?.length || gltf.buffers[0].uri || gltf.buffers.slice(1).some(b=>b.uri ||
      !b.extensions?.EXT_meshopt_compression?.fallback) || gltf.animations?.length ||
      gltf.skins?.length || Object.keys(gltf.extensions??{}).length) throw Error('Unexpected map content');
  const preserve=preservedImages(gltf), imageViews=new Set(), assets=new Map(), imageFiles=[], embedded=[];
  for (const [index,img] of gltf.images.entries()) {
    const type=ext[img.mimeType], data=bufferBytes(bin,gltf.bufferViews[img.bufferView]);
    if (!type || img.uri) throw Error('Expected an embedded map image');
    imageViews.add(img.bufferView);
    const digest=sha(data), name='image-'+digest.slice(0,24)+'.'+type;
    if (assets.has(name) && assets.get(name).sha256!==digest) throw Error('Map image key collision');
    const keep=previews && preserve.has(index), mip=previews?.get(digest);
    if (previews && !keep && !mip) throw Error('Missing verified map preview: '+digest);
    if (!keep) assets.set(name,{name,data,sha256:digest,mimeType:img.mimeType,preview:mip?.metadata});
    imageFiles.push(keep ? null : name);
    embedded.push(keep ? data : mip?.data);
    if (!previews) img.uri=name;
    else if (!keep) img.mimeType='image/png';
    delete img.bufferView;
  }
  const views=[], copied=[], offsets=new Map(), indices=new Map();
  let size=0;
  function append(data){
    const offset=align(size);
    if (offset!==size) copied.push(Buffer.alloc(offset-size));
    copied.push(data);
    size=offset+data.length;
    return offset;
  }
  function relocate(ref){
    const key=(ref.byteOffset??0)+':'+ref.byteLength;
    if (!offsets.has(key)) offsets.set(key,append(bufferBytes(bin,ref)));
    ref.byteOffset=offsets.get(key);
  }
  for (const [old,view] of gltf.bufferViews.entries()) {
    if (imageViews.has(old)) continue;
    if (view.buffer===0) relocate(view);
    else if (!gltf.buffers[view.buffer]?.extensions?.EXT_meshopt_compression?.fallback) {
      throw Error('Unexpected buffer view source');
    }
    if (view.extensions?.EXT_meshopt_compression) relocate(view.extensions.EXT_meshopt_compression);
    indices.set(old,views.length);
    views.push(view);
  }
  function remap(ref){
    if (!Number.isInteger(ref?.bufferView)) return;
    if (!indices.has(ref.bufferView)) throw Error('A map accessor shares an image bufferView');
    ref.bufferView=indices.get(ref.bufferView);
  }
  for (const acc of gltf.accessors) {
    remap(acc); remap(acc.sparse?.indices); remap(acc.sparse?.values);
  }
  const embeddedViews=new Map();
  for (const [index,data] of embedded.entries()) {
    if (!data) continue;
    const digest=sha(data);
    if (!embeddedViews.has(digest)) {
      embeddedViews.set(digest,views.length);
      views.push({buffer:0,byteOffset:append(data),byteLength:data.length});
    }
    gltf.images[index].bufferView=embeddedViews.get(digest);
  }
  gltf.bufferViews=views;
  gltf.buffers[0].byteLength=size;
  return {core:writeGlb(gltf,Buffer.concat(copied,size)),assets,imageFiles,gltf};
}

export async function measureMapImageBounds(core,gltf) {
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Parse the same transforms as the game without decoding texture pixels.
  loader.register(() => ({name:'OfflineTextureBounds',loadTexture:() => Promise.resolve(new Texture())}));
  const {scene,parser}=await loader.parseAsync(core.buffer.slice(core.byteOffset,core.byteOffset+core.byteLength),'');
  const bounds=gltf.images.map(()=>[]);
  const images=gltf.materials.map(mat=>{
    const imageIds=new Set();
    visitMaterialImages(mat,gltf,src=>imageIds.add(src));
    return [...imageIds];
  });
  const matrix=new Matrix4();
  scene.updateMatrixWorld(true);
  scene.traverse(mesh=>{
    if (!mesh.isMesh) return;
    const source=parser.associations.get(mesh.material)?.materials;
    if (!Number.isInteger(source) || !images[source].length) return;
    mesh.geometry.computeBoundingBox();
    const add=transform=>{
      const {min,max}=new Box3().copy(mesh.geometry.boundingBox).applyMatrix4(transform);
      const row=[...min.toArray().map(x=>Math.floor(x*1000)/1000),
        ...max.toArray().map(x=>Math.ceil(x*1000)/1000)];
      if (!row.every(Number.isFinite)) throw Error('Invalid world bounds');
      for (const img of images[source]) bounds[img].push(row);
    };
    if (mesh.isInstancedMesh) for (let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,matrix);
      add(matrix.premultiply(mesh.matrixWorld));
    } else add(mesh.matrixWorld);
  });
  return bounds;
}

async function emit(path,data,check) {
  if (check) {
    if (!Buffer.from(data).equals(await readFile(path))) throw Error('Stale stream asset: '+path);
  } else {
    await mkdir(dirname(path),{recursive:true});
    await writeFile(path,data);
  }
}

const sourcePin='dd9b24c8d628e0aac8775b1f3d6ed13881e957d46869c39babedc2abccd8f5da';
const readJSON=async path=>JSON.parse(await readFile(path,'utf8'));

export async function buildRC07Stream(root='.',{check=false}={}) {
  const at=path=>resolve(root,path), dist=path=>at('dist/room-305/'+path);
  const map=await readJSON(dist('school-map.json'));
  const source=Buffer.concat(await Promise.all([0,1].map(i=>readFile(at('preview-assets/room-305/school.glb.part'+i)))));
  if (sha(source)!==sourcePin || map.geometry.sha256!==sourcePin || source.length!==map.geometry.bytes) {
    throw Error('RC07 stream source pin mismatch');
  }
  return buildSchoolStream(root, {check, map, source, previewRoot:'preview-assets/room-305-stream/'});
}

export async function buildSchoolStream(root, {check, map, source, previewRoot}) {
  const at=path=>resolve(root,path), dist=path=>at('dist/room-305/'+path);
  const sourcePin=map.geometry.sha256;
  if (sha(source)!==sourcePin || source.length!==map.geometry.bytes) throw Error('Stream source pin mismatch');
  const index=await readJSON(at(previewRoot+'mips.json'));
  if (index.version!==1 || index.sourceSha256!==sourcePin) throw Error('RC07 mip source pin mismatch');
  const previews=new Map();
  for (const [digest,meta] of Object.entries(index.images)) {
    if (!/^[a-f0-9]{64}$/.test(digest)) throw Error('Invalid source image digest');
    const data=await readFile(at(previewRoot+'mip-'+digest.slice(0,24)+'.png'));
    if (data.length<33 || data.subarray(0,8).toString('hex')!=='89504e470d0a1a0a' ||
        data.toString('ascii',12,16)!=='IHDR' || ![2,6].includes(data[25])) throw Error('Invalid preview PNG');
    const width=data.readUInt32BE(16),height=data.readUInt32BE(20);
    if (width<1 || height<1 || width>128 || height>128 || data.length!==meta.bytes ||
        sha(data)!==meta.sha256 || width!==meta.width || height!==meta.height ||
        (data[25]===6)!==meta.alpha) throw Error('Corrupt or oversized pinned image preview');
    previews.set(digest,{data,metadata:meta});
  }
  const {core,gltf,assets,imageFiles}=partitionMapImages(source,previews);
  if (assets.size!==previews.size) throw Error('Stale or unused image preview');
  const bounds=await measureMapImageBounds(core,gltf);
  const folder='maps/stream-'+sourcePin.slice(0,16)+'/';
  const coreHash=sha(core),coreURL=folder+'core-'+coreHash.slice(0,24)+'.glb';
  const parts=[];
  for (let start=0,i=0;start<core.length;start+=partBytes,i++){
    const data=core.subarray(start,start+partBytes),url=coreURL+'.part'+i;
    await emit(dist(url),data,check);
    await emit(dist(url+'.gz'),gzipSync(data,{level:9}),check);
    parts.push({url,bytes:data.length,sha256:sha(data)});
  }
  await emit(dist(coreURL),core,check);
  const chunks=[];
  for (const asset of [...assets.values()].sort((a,b)=>a.name.localeCompare(b.name,'en'))){
    const images=imageFiles.flatMap((file,i)=>file===asset.name ? [i] : []);
    const receivers=[...new Map(images.flatMap(i=>bounds[i]).map(box=>[box.join(','),box])).values()];
    const url=folder+asset.name;
    await emit(dist(url),asset.data,check);
    chunks.push({url,bytes:asset.data.length,sha256:asset.sha256,mimeType:asset.mimeType,images,bounds:receivers,preview:asset.preview});
  }
  const pinnedLight=['school-field-'+sourcePin.slice(0,16)+'-r2.bin','floor-light-f1.png','floor-light-f2.png',
    'floor-light-f3.png','floor-irradiance.json','night-panels.png'];
  const lighting=await Promise.all(pinnedLight.map(async url=>{
    const data=await readFile(dist(url));
    return {url,bytes:data.length,sha256:sha(data)};
  }));
  const manifest={schemaVersion:1,mapVersion:map.version,geometrySha256:sourcePin,sourceBytes:source.length,
    core:{url:coreURL,bytes:core.length,sha256:coreHash,parts},chunks,lighting};
  validateStreamingPlan(map,manifest);
  const json=JSON.stringify(manifest)+'\n';
  if (sha(json)!==schoolStreamIndex(sourcePin)) throw Error('School stream index digest mismatch: '+sha(json));
  await emit(dist('maps/stream-v1-'+sourcePin.slice(0,16)+'.json'),json,check);
  console.log(`Verified school stream: ${core.length} core bytes, ${chunks.length} upgraded images.`);
  return manifest;
}

if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  await buildRC07Stream('.',{check:process.argv.includes('--check')});
}
