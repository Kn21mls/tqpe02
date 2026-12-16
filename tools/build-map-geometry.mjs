// RC07 pilot: only audited, opaque, untextured, non-interactive decoration.
// gltfpack merged many primitives in four *shared* compressed bufferViews.
// Repack raw pre-filter bytes, never requantize, re-export or re-order nodes.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import Encoder from 'meshoptimizer/meshopt_encoder.js';
import Simplifier from 'meshoptimizer/meshopt_simplifier.js';
import {MeshoptDecoder as Decoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {partBytes} from '../rc07-transfer.js';
import {readStreamGlb, writeGlb} from './build-map-stream.mjs';

const pin = 'dd9b24c8d628e0aa';
const parentPin = 'a8a621e0f44f1bb8e51ed78e8a7fa866f5f2a46ad017f65d7b4d43017ea56269';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const aligned = n => Math.ceil(n/4)*4;
const ext = 'EXT_meshopt_compression';
const zip = view => view.extensions[ext];

// Identity transforms are a deliberate constraint, not an assumption about
// all rooms. Mesh IDs below are only meaningful for this one pinned source.
const isolated = [
  ['atrium-sign', 0, 26, 'text_black'],
  ['gallery-sign', 143, 5, 'text_white'],
  ['upstairs-leaf', 218, 36, 'leaf'],
];
// Packed vegetation receivers contain many disconnected plants. A single
// school-wide bounding box defeats proximity streaming; use local sectors.
// All architectural, textured, interactive and moving receivers remain in core.
const sectorReceivers = [
  [9, 55, 'leaf_mid'],
  [0, 27, 'leaf_dark'],
  [9, 61, 'plant_stem'],
];

function splitSectors(index, vertices) {
  const groups = new Map();
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i]*3, b = index[i+1]*3, c = index[i+2]*3;
    const cell = [13,3.6,13].map((size,k) =>
      Math.floor(((vertices[a+k]+vertices[b+k]+vertices[c+k])/3 + size*.2)/size)).join(',');
    const group = groups.get(cell) ?? [];
    if (!groups.has(cell)) groups.set(cell,group);
    group.push(index[i],index[i+1],index[i+2]);
  }
  const Type = index.constructor;
  return [...groups].sort(([a],[b]) => a.localeCompare(b,'en')).map(([cell,ids]) => [cell,Type.from(ids)]);
}

function vertexBounds(vertices, index) {
  const bounds = [Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  for (const v of index) {
    for (let k=0;k<3;k++) {
      const n=vertices[v*3+k];
      bounds[k]=Math.min(bounds[k],n);
      bounds[k+3]=Math.max(bounds[k+3],n);
    }
  }
  return bounds;
}


function readView(view, bin, filtered=false) {
  const {count, byteStride, byteOffset, byteLength, mode, filter} = zip(view);
  const decoded = Buffer.alloc(count * byteStride);
  Decoder.decodeGltfBuffer(decoded, count, byteStride,
    bin.subarray(byteOffset,byteOffset + byteLength), mode, filtered ? filter : undefined);
  return decoded;
}

function packView(view, source) {
  const meta = zip(view);
  view.byteLength = source.byteLength;
  meta.count = source.byteLength / meta.byteStride;
  const compressed = Encoder.encodeGltfBuffer(source,meta.count,meta.byteStride,meta.mode);
  meta.byteLength = compressed.byteLength;
  return Buffer.from(compressed);
}

function assemble(gltf, payloads) {
  let length=0, fallback=0;
  const parts=[];
  for (const [i,view] of gltf.bufferViews.entries()) {
    const payload = payloads[i];
    if (view.buffer === 1) {
      view.byteOffset = fallback;
      fallback += aligned(view.byteLength);
      zip(view).byteOffset = length;
      assert.equal(zip(view).byteLength,payload.length);
    } else {
      assert.equal(view.buffer,0);
      view.byteOffset = length;
      assert.equal(view.byteLength,payload.length);
    }
    parts.push(payload,Buffer.alloc(aligned(payload.length)-payload.length));
    length += aligned(payload.length);
  }
  gltf.buffers[0].byteLength = length;
  gltf.buffers[1].byteLength = fallback;
  return writeGlb(gltf,Buffer.concat(parts));
}

function subset(source, index, weld=false) {
  // Welding is only for position-only collision. All oriented faces remain
  // in source order. Never weld a visual seam or share its disposal lifetime.
  const {positions,normals} = source;
  const vertices = new Map(), ids=[];
  const remapped=index.map(id=>{
    const key=weld ? positions.toString('latin1',id*12,id*12+12) : id;
    if (!vertices.has(key)) {
      vertices.set(key,ids.length);
      ids.push(id);
    }
    return vertices.get(key);
  });
  function copy(array,stride) {
    const out=Buffer.alloc(ids.length*stride);
    for (let j=0; j<ids.length; j++) array.copy(out,j*stride,ids[j]*stride,ids[j]*stride+stride);
    return out;
  }
  return {positions:copy(positions,12),normals:weld ? null : copy(normals,4),index:remapped};
}

function visualGlb(source, entries) {
  const doc={asset:{version:'2.0'}, extensionsUsed:[ext,'KHR_mesh_quantization'],
    extensionsRequired:[ext,'KHR_mesh_quantization'], buffers:structuredClone(source.buffers),
    bufferViews:[],accessors:[],meshes:[],nodes:[],scenes:[{nodes:[]}],scene:0};
  const payloads=[];
  for (const {attributes,indices,data,bounds} of entries) {
    const add=(id,raw,extent)=>{
      const acc=structuredClone(source.accessors[id]);
      const view=structuredClone(source.bufferViews[acc.bufferView]);
      const packed=packView(view,raw);
      acc.byteOffset=0;
      if (extent) {
        acc.min=extent.slice(0,3);
        acc.max=extent.slice(3,6);
      }
      acc.bufferView=doc.bufferViews.push(view)-1;
      acc.count=zip(view).count;
      payloads.push(packed);
      return doc.accessors.push(acc)-1;
    };
    const p={attributes:{POSITION:add(attributes.POSITION,data.positions,bounds),
      NORMAL:add(attributes.NORMAL,data.normals)},indices:add(indices,data.index)};
    const node={mesh:doc.meshes.push({primitives:[p]})-1};
    doc.scenes[0].nodes.push(doc.nodes.push(node)-1);
  }
  return assemble(doc,payloads);
}

function coreGlb(source, bin, raw, replacements) {
  const doc=structuredClone(source);
  const payloads=doc.bufferViews.map((view,i)=>{
    if (!raw[i]) {
      const {byteOffset,byteLength}=view.buffer===1?zip(view):view;
      return bin.subarray(byteOffset,byteOffset+byteLength);
    }
    const pieces=[];
    let offset=0;
    const stride=zip(view).byteStride;
    for (const [id,acc] of doc.accessors.entries()) {
      if (acc.bufferView!==i) continue;
      const bytes = replacements.has(id) ? replacements.get(id) :
        raw[i].subarray(acc.byteOffset,acc.byteOffset+acc.count*stride);
      if (bytes===null) {
        // An implicit zero-filled normal keeps GLTFLoader's authored material
        // shading variant; the hidden collision surface uses face normals.
        delete acc.bufferView;
        delete acc.byteOffset;
        acc.count=replacements.get(id-1).length/12;
        continue;
      }
      pieces.push(bytes);
      acc.byteOffset=offset;
      acc.count=bytes.byteLength/stride;
      offset+=bytes.byteLength;
    }
    return packView(view,Buffer.concat(pieces));
  });
  return assemble(doc,payloads);
}

export async function splitRC07Geometry(core,parentCoreSha256) {
  assert.equal(sha(core),parentCoreSha256,'Geometry pilot requires exact parent core');
  await Promise.all([Decoder.ready,Encoder.ready,Simplifier.ready]);
  const {gltf:g,bin}=readStreamGlb(core);
  const raw=g.bufferViews.slice(0,4).map(view=>readView(view,bin));
  const points=readView(g.bufferViews[0],bin,true);
  const replacements=new Map(), zones=[], sectors=new Map();
  const allReceivers = [...isolated, ...sectorReceivers.map(r=>[null,...r])];
  for (const [id,mesh,primitive,name] of allReceivers) {
    const {attributes,indices,material}=g.meshes[mesh].primitives[primitive];
    const occupants=g.scenes[g.scene].nodes.map(i=>g.nodes[i]).filter(n=>n.mesh===mesh);
    assert.deepEqual(occupants,[{mesh}]);
    assert.equal(g.materials[material].name,name);
    assert(!g.materials[material].alphaMode && !JSON.stringify(g.materials[material]).includes('Texture'),
      'A layered or textured material cannot use a geometry proxy');
    assert.deepEqual(Object.keys(attributes).sort(),['NORMAL','POSITION']);
    const [pos,norm,idx]=[attributes.POSITION, attributes.NORMAL, indices].map(i=>g.accessors[i]);
    assert.equal(pos.bufferView,0);
    assert.equal(norm.bufferView,1);
    assert.equal(attributes.NORMAL,attributes.POSITION+1);
    assert([2,3].includes(idx.bufferView));
    const Index = idx.componentType===5123 ? Uint16Array : Uint32Array;
    const index = new Index(raw[idx.bufferView].buffer,idx.byteOffset,idx.count);
    const data={positions:raw[0].subarray(pos.byteOffset,pos.byteOffset+pos.count*12),
      normals:raw[1].subarray(norm.byteOffset,norm.byteOffset+norm.count*4),index};
    const collision=subset(data,index,true);
    replacements.set(attributes.POSITION,collision.positions);
    replacements.set(attributes.NORMAL,null);
    replacements.set(indices,Buffer.from(collision.index.buffer));
    const vertices=new Float32Array(points.buffer,pos.byteOffset,pos.count*3);
    const selection = id ? [[id,index]] : splitSectors(index,vertices);
    for (const [cell,indicesHere] of selection) {
      const [approx,error] = id
        ? Simplifier.simplify(indicesHere,vertices,3,Math.floor(indicesHere.length/30)*3,.0025)
        : Simplifier.simplify(indicesHere,vertices,3,Math.max(3,Math.floor(indicesHere.length/10)*3),.06,
            ['Sparse','LockBorder','ErrorAbsolute','Prune']);
      assert(approx.length && error<=(id ? .002501 : .060001),'Invalid visual proxy');
      const native = id ? data : subset(data,indicesHere);
      const proxy = subset(data,approx);
      const bounds = vertexBounds(vertices,indicesHere);
      const receiver = {attributes,indices,data:native,bounds};
      const group = {
        bounds,
        target:{mesh,primitive,material},
        detail:receiver,
        proxy:{attributes,indices,data:proxy,bounds:vertexBounds(vertices,approx)},
        residentBytes:native.positions.length+native.normals.length+native.index.byteLength,
      };
      if (id) zones.push([id,[group]]);
      else {
        if (!sectors.has(cell)) sectors.set(cell,[]);
        sectors.get(cell).push(group);
      }
    }
  }
  const proxies = [];
  const output = [...zones,...[...sectors].sort(([a],[b])=>a.localeCompare(b,'en'))
    .map(([, groups],i)=>['foliage-'+String(i+1).padStart(2,'0'),groups])].map(([id,groups])=>{
    const parts=groups.map(g=>g.detail);
    for (const {proxy} of groups) proxies.push(proxy);
    const bounds=groups[0].bounds.map((v,k)=>groups.reduce((n,g)=>
      (k<3 ? Math.min : Math.max)(n,g.bounds[k]),v));
    return {id,bounds,targets:groups.map(g=>g.target),
      residentBytes:groups.reduce((bytes,g)=>bytes+g.residentBytes,0),
      data:visualGlb(g,parts)};
  });
  return {core:coreGlb(g,bin,raw,replacements),proxy:visualGlb(g,proxies),zones:output};
}

export async function buildRC07Geometry(root='.',{check=false}={}) {
  const dist=url=>resolve(root,'dist/room-305',url);
  const source=await readFile(dist('maps/stream-v1-'+pin+'.json'));
  assert.equal(sha(source),parentPin,'Stale parent stream');
  const parent=JSON.parse(source);
  const {core,proxy,zones}=await splitRC07Geometry(await readFile(dist(parent.core.url)),parent.core.sha256);
  async function emit(url,bytes) {
    if (check) assert.equal(sha(await readFile(dist(url))),sha(bytes),'Stale geometry stream: '+url);
    else await writeFile(dist(url),bytes);
    return {url,bytes:bytes.length,sha256:sha(bytes)};
  }
  function asset(kind,bytes) {
    return emit('maps/stream-'+pin+'/geo-'+kind+'-'+sha(bytes).slice(0,24)+'.glb',bytes);
  }
  const manifest={schemaVersion:2,mapVersion:parent.mapVersion,geometrySha256:parent.geometrySha256,
    parentCoreSha256:parent.core.sha256,core:await asset('core',core),proxy:await asset('proxy',proxy),zones:[]};
  manifest.core.parts=[];
  for (let offset=0; offset<core.length; offset+=partBytes) {
    manifest.core.parts.push(await emit(manifest.core.url+'.part'+manifest.core.parts.length,
      core.subarray(offset,offset+partBytes)));
  }
  for (const {data,...metadata} of zones) manifest.zones.push({...metadata,...await asset('zone',data)});
  const entry=await emit('maps/geometry-v2-'+pin+'.json',Buffer.from(JSON.stringify(manifest)+'\n'));
  console.log('Verified optional geometry pilot:',entry.sha256,core.length,proxy.length,zones.map(z=>z.data.length));
  return manifest;
}

if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  await buildRC07Geometry('.',{check:process.argv.includes('--check')});
}
