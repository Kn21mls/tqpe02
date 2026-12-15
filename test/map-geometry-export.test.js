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

test('RC07 pilot streams visual triangles, not physics, IDs, textures or gameplay nodes',async()=>{
  const input=parentCore();
  const {core,proxy,zones}=await splitRC07Geometry(input,pin);
  const a=decode(input), b=decode(core);
  for (const field of ['nodes','scenes','meshes','materials','images','textures','samplers']) {
    assert.deepEqual(b.g[field],a.g[field],field);
  }
  const low=(await loadMapScene(proxy)).children;
  assert.equal(low.length,zones.length);
  const replaced=new Set();
  let triangles=0;
  for (const [i,zone] of zones.entries()) {
    const [{mesh,primitive,material}]=zone.targets;
    const p=a.g.meshes[mesh].primitives[primitive];
    assert.equal(p.material,material);
    const pos=a.g.accessors[p.attributes.POSITION];
    assert.deepEqual(zone.bounds,[...pos.min,...pos.max]);
    const detail=decode(zone.data), high=detail.g.meshes[0].primitives[0];
    for (const key of ['POSITION','NORMAL']) {
      assert.ok(detail.bytesOf(high.attributes[key]).equals(a.bytesOf(p.attributes[key])),key+' detail '+zone.id);
      replaced.add(p.attributes[key]);
    }
    replaced.add(p.indices);
    compareFaces(a,p,b,p);
    compareFaces(a,p,detail,high);
    const original=a.g.accessors[p.indices].count;
    triangles+=original/3;
    assert.ok(low[i].geometry.index.count>0 && low[i].geometry.index.count<original);
    assert.equal((await loadMapScene(zone.data)).children[0].geometry.index.count,original);
    assert.ok(b.g.accessors[p.attributes.POSITION].count<pos.count);
  }
  assert.equal(triangles,165268);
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
