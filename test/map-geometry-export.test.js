import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {findCoverSpots} from '../cover.js';
import {roomDoorKeys} from '../doors.js';
import {scanSchoolProps} from '../school-props.js';
import {splitRC07Geometry} from '../tools/build-map-geometry.mjs';
import {partitionMapImages, readStreamGlb} from '../tools/build-map-stream.mjs';
import {loadMapCollision, loadMapScene} from '../tools/check_map_geometry.js';
import {decodeVisual, decodedGeometryBytes} from '../geometry-stream.js';

const pin='15d45acbf9d024fad17dce50a3376cdcfd107d7595cad0f3a32303a43e8068ec';
function parentCore() {
  // Do not require a prior build or generated files in dist.
  const asset=name=>readFileSync(new URL('../preview-assets/room-305'+name,import.meta.url));
  const source=Buffer.concat([0,1].map(i=>asset('/school.glb.part'+i)));
  const previews=new Map();
  for (const [digest,metadata] of Object.entries(JSON.parse(asset('-stream/mips.json')).images)) {
    previews.set(digest,{metadata,data:asset('-stream/mip-'+digest.slice(0,24)+'.png')});
  }
  return partitionMapImages(source,previews).core;
}

function decode(bytes) {
  const {gltf:g,bin}=readStreamGlb(bytes);
  const views=g.bufferViews.map(view=>{
    const meta=view.extensions?.EXT_meshopt_compression;
    const {byteOffset=0,byteLength}=meta??view;
    const compressed=bin.subarray(byteOffset,byteOffset+byteLength);
    if (!meta) return compressed;
    const {count,byteStride,mode,filter}=meta;
    const out=Buffer.alloc(count*byteStride);
    MeshoptDecoder.decodeGltfBuffer(out,count,byteStride,compressed,mode,filter);
    return out;
  });
  const bytesOf=id=>{
    const {bufferView,count,byteOffset=0}=g.accessors[id];
    const stride=g.bufferViews[bufferView].extensions.EXT_meshopt_compression.byteStride;
    return views[bufferView].subarray(byteOffset,byteOffset+count*stride);
  };
  return {g,views,bytesOf};
}

// Compare every collision corner in its original winding, not just the AABB.
// A triangle encoder may choose any of the three cyclic permutations.
function compareFaces(before,a,after,b) {
  function expanded(doc,p) {
    const idx=doc.bytesOf(p.indices), pos=doc.bytesOf(p.attributes.POSITION);
    const ArrayType=doc.g.accessors[p.indices].componentType===5123?Uint16Array:Uint32Array;
    const indices=new ArrayType(idx.buffer,idx.byteOffset,idx.length/ArrayType.BYTES_PER_ELEMENT);
    const points=new Uint32Array(pos.buffer,pos.byteOffset,pos.length/4);
    return {indices,points};
  }
  const x=expanded(before,a), y=expanded(after,b);
  function same(i,j) {
    const u=x.indices[i]*3, v=y.indices[j]*3;
    return x.points[u]===y.points[v] && x.points[u+1]===y.points[v+1] && x.points[u+2]===y.points[v+2];
  }
  assert.equal(y.indices.length,x.indices.length);
  for (let i=0;i<x.indices.length;i+=3) {
    if (same(i,i) && same(i+1,i+1) && same(i+2,i+2)) continue;
    if (same(i,i+1) && same(i+1,i+2) && same(i+2,i)) continue;
    if (same(i,i+2) && same(i+1,i) && same(i+2,i+1)) continue;
    assert.fail('Changed oriented triangle '+i/3);
  }
}

async function gameplay(bytes) {
  const {sourceMeshes:meshes,hit,doors}=await loadMapCollision(bytes,{extended:true,room305:true,rc07:true});
  const props=scanSchoolProps(meshes).entries;
  const covers=findCoverSpots({meshes,hit,props,requireShell:true});
  return {
    doors:[...roomDoorKeys(doors).keys()].sort(),
    props:props.map(p=>[p.id,p.family,p.centre.toArray()]),
    covers:covers.map(c=>[c.id,c.type,c.entry.toArray()]),
  };
}

test('RC07 pilot rejects a mismatched source before extracting decoration',async()=>{
  await assert.rejects(splitRC07Geometry(Buffer.alloc(8),pin),/exact parent core/);
});

// The order of visual triangle batches may change, but every winding and
// per-corner normal/position byte must match the original face exactly.
function addFaces(doc,p,counts,amount) {
  const idx=doc.bytesOf(p.indices), pos=doc.bytesOf(p.attributes.POSITION), normal=doc.bytesOf(p.attributes.NORMAL);
  const ArrayType=doc.g.accessors[p.indices].componentType===5123?Uint16Array:Uint32Array;
  const indices=new ArrayType(idx.buffer,idx.byteOffset,idx.length/ArrayType.BYTES_PER_ELEMENT);
  const key = i=>pos.toString('hex',i*12,i*12+12)+normal.toString('hex',i*4,i*4+4);
  for(let i=0;i<indices.length;i+=3){
    const a=key(indices[i]), b=key(indices[i+1]), c=key(indices[i+2]);
    const face = a<=b && a<=c ? a+b+c : b<=c ? b+c+a : c+a+b;
    const total = (counts.get(face)??0) + amount;
    if (!total) counts.delete(face); else counts.set(face,total);
  }
}

test('exact RC07 faces, playable IDs, textures and UVs survive zoned visual streaming', async()=>{
  const input=parentCore();
  const {core,proxy,zones}=await splitRC07Geometry(input,pin);
  const a=decode(input), b=decode(core);
  for (const field of ['nodes','scenes','meshes','materials','images','textures','samplers']) {
    assert.deepEqual(b.g[field],a.g[field],field);
  }
  assert.ok(zones.length>=12 && zones.length<=64);
  const low=(await loadMapScene(proxy)).children;
  assert.equal(low.length,zones.reduce((n,z)=>n+z.targets.length,0));
  const replaced=new Set(), faces=new Map();
  let triangles=0, proxyTris=0, i=0;
  for (const zone of zones) {
    const detail=decode(zone.data);
    // Browser uses this same decoder and byte budget before binding.
    const model=await decodeVisual(zone.data.buffer.slice(zone.data.byteOffset,zone.data.byteOffset+zone.data.byteLength),zone.targets.length);
    assert.equal(decodedGeometryBytes(model),zone.residentBytes,zone.id+' decoded budget');
    for (const [j,{mesh,primitive,material}] of zone.targets.entries()) {
      const p=a.g.meshes[mesh].primitives[primitive];
      assert.equal(p.material,material);
      const high=detail.g.meshes[j].primitives[0];
      const index=detail.g.accessors[high.indices];
      assert.ok(low[i].geometry.index.count>0 && low[i].geometry.index.count<=index.count);
      triangles+=index.count/3;
      proxyTris+=low[i++].geometry.index.count/3;
      const pos=detail.g.accessors[high.attributes.POSITION];
      for(let k=0;k<3;k++) {
        assert.ok(zone.bounds[k]<=pos.min[k]);
        assert.ok(zone.bounds[k+3]>=pos.max[k]);
      }
      const slot = mesh+':'+primitive;
      if (!faces.has(slot)) {
        faces.set(slot,new Map());
        addFaces(a,p,faces.get(slot),1);
        compareFaces(a,p,b,p);
        assert.ok(b.g.accessors[p.attributes.POSITION].count<a.g.accessors[p.attributes.POSITION].count);
      }
      addFaces(detail,high,faces.get(slot),-1);
      replaced.add(p.attributes.POSITION);
      replaced.add(p.attributes.NORMAL);
      replaced.add(p.indices);
    }
  }
  assert.equal(triangles,416096);
  assert.ok(proxyTris < triangles * .65, 'proxy aggregate should save actual triangles');
  for (const [slot,residual] of faces) assert.equal(residual.size,0,slot+' oriented faces');
  for (const [id,acc] of a.g.accessors.entries()) {
    if (replaced.has(id)) continue;
    assert.deepEqual({...b.g.accessors[id],byteOffset:0},{...acc,byteOffset:0});
    if (acc.bufferView<4) assert.ok(a.bytesOf(id).equals(b.bytesOf(id)),'accessor '+id);
  }
  for (let i=4;i<a.views.length;i++) assert.ok(a.views[i].equals(b.views[i]),'bufferView '+i);
  const expected=await gameplay(input);
  assert.ok(expected.doors.length>0 && expected.props.length>0 && expected.covers.length>0);
  assert.deepEqual(await gameplay(core),expected);
});
