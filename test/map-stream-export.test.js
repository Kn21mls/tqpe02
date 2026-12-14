import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {measureMapImageBounds, partitionMapImages, preservedImages, readStreamGlb} from '../tools/build-map-stream.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const bytesOf=({buffer,byteOffset=0,byteLength},{bin})=>{
  assert.equal(buffer,0);
  return bin.subarray(byteOffset,byteOffset+byteLength);
};
const compressed='EXT_meshopt_compression';

test('RC07 stream preserves exact geometry, UVs, material IDs and full textures',async()=>{
  const source=Buffer.concat(await Promise.all([0,1].map(i=>readFile(
    new URL('../preview-assets/room-305/school.glb.part'+i,import.meta.url)))));
  const a=readStreamGlb(source);
  const mips=new URL('../preview-assets/room-305-stream/',import.meta.url);
  const index=JSON.parse(await readFile(new URL('mips.json',mips)));
  assert.equal(sha(source),index.sourceSha256);
  const previews=new Map();
  for (const [digest,metadata] of Object.entries(index.images)){
    const data=await readFile(new URL('mip-'+digest.slice(0,24)+'.png',mips));
    assert.equal(sha(data),metadata.sha256);
    assert.equal(data[25]===6,metadata.alpha);
    assert.equal(data.readUInt32BE(16),metadata.width);
    assert.equal(data.readUInt32BE(20),metadata.height);
    previews.set(digest,{data,metadata});
  }
  const {core,assets,imageFiles}=partitionMapImages(source,previews);
  const b=readStreamGlb(core);
  assert.ok(core.length<source.length*.65);
  assert.equal(a.gltf.images.length,b.gltf.images.length);
  for (const field of ['meshes','materials','textures','samplers','nodes','scenes','scene','extensionsUsed','extensionsRequired']){
    assert.deepEqual(a.gltf[field],b.gltf[field],field);
  }
  const viewed=new Set();
  for (const [i,old] of a.gltf.accessors.entries()){
    const now=b.gltf.accessors[i];
    assert.deepEqual({...old,bufferView:0},{...now,bufferView:0},'accessor '+i);
    if (old.bufferView===undefined) continue;
    const pair=old.bufferView+':'+now.bufferView;
    if (viewed.has(pair)) continue;
    viewed.add(pair);
    const av=a.gltf.bufferViews[old.bufferView],bv=b.gltf.bufferViews[now.bufferView];
    assert.equal(av.buffer,bv.buffer);
    const ac=av.extensions?.[compressed],bc=bv.extensions?.[compressed];
    if(ac){
      assert.deepEqual({...ac,byteOffset:0},{...bc,byteOffset:0});
      assert.deepEqual(bytesOf(ac,a),bytesOf(bc,b));
    } else assert.deepEqual(bytesOf(av,a),bytesOf(bv,b));
  }
  const preserved=preservedImages(a.gltf);
  assert.equal(preserved.size,22);
  assert.equal(assets.size,60);
  for (const [i,img] of a.gltf.images.entries()){
    const full=bytesOf(a.gltf.bufferViews[img.bufferView],a);
    const low=b.gltf.images[i];
    assert.equal(low.uri,undefined);
    const pixels=bytesOf(b.gltf.bufferViews[low.bufferView],b);
    if(preserved.has(i)){
      assert.equal(imageFiles[i],null);
      assert.equal(low.mimeType,img.mimeType);
      assert.deepEqual(pixels,full,'no reduced emissive/alpha image '+i);
    } else {
      const upgrade=assets.get(imageFiles[i]);
      assert.equal(low.mimeType,'image/png');
      assert.equal(upgrade.mimeType,img.mimeType);
      assert.deepEqual(upgrade.data,full,'byte-identical upgrade '+i);
      assert.deepEqual(pixels,previews.get(sha(full)).data);
    }
  }
  const bounds=await measureMapImageBounds(core,b.gltf);
  assert.equal(bounds.length,82);
  assert.ok(bounds.filter(group=>group.length).length>=80);
  assert.ok(bounds.every(group=>group.every(box=>box.every(Number.isFinite)&&
    box.slice(0,3).every((min,axis)=>min<=box[axis+3]))));
});
