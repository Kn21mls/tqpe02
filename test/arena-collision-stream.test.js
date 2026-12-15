import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {MeshBVH} from 'three-mesh-bvh';
import {BufferGeometry, Float32BufferAttribute, Vector3} from 'three';
import {arenaMagic, readArenaCollision, readArenaCollisionStream} from '../arena-collision.js';

const version = 'a'.repeat(64);
function fixture() {
  const g = new BufferGeometry();
  const vertex = new Float32Array([0,0,0, 0,0,1, 1,0,0]);
  g.setAttribute('position',new Float32BufferAttribute(vertex,3));
  g.setIndex([0,1,2]);
  const tree = MeshBVH.serialize(new MeshBVH(g),{cloneBuffers:false});
  const json = Buffer.from(JSON.stringify({version, origin:[0,0,0], nodes:[[0,0,0,0,0]],
    links:[[]], hunter:0, tasks:[], interactions:{covers:[],doors:[]},propIds:[]}));
  const info = Buffer.alloc(Math.ceil(json.length/4)*4,0x20);
  json.copy(info);
  const words = new Uint32Array([arenaMagic,2,info.length,vertex.length,3,tree.roots[0].byteLength]);
  return Buffer.concat([Buffer.from(words.buffer),info,Buffer.from(vertex.buffer),
    Buffer.from(Uint32Array.from(tree.index).buffer),Buffer.from(tree.roots[0])]);
}
function chunked(bytes, chunkSize) {
  return new ReadableStream({start(c){for(let i=0;i<bytes.length;i+=chunkSize)c.enqueue(bytes.subarray(i,i+chunkSize));c.close();}});
}
const digest = data => createHash('sha256').update(data).digest('hex');
function read(bytes, size, expect, chunkSize=17) {
  const hash=createHash('sha256');
  return readArenaCollisionStream(chunked(bytes,chunkSize),size,version,b=>hash.update(b),()=>hash.digest('hex')===expect);
}
test('streaming the authenticated header, mesh, and BVH sections preserves the exact raycast',async()=>{
  const bytes=fixture();
  const original=readArenaCollision(Uint8Array.from(bytes).buffer,version);
  for(const n of [1,17,24,109,bytes.length]){
    const result=await read(bytes,bytes.length,digest(bytes),n);
    const ray=[new Vector3(.2,1,.2),new Vector3(0,-1,0),3];
    assert.equal(result.hit(...ray).distance,original.hit(...ray).distance);
    assert.deepEqual(result.interactions,original.interactions);
  }
});
test('truncated, oversized, malformed, or unpinned collision inputs never become ready',async()=>{
  const bytes=fixture();
  await assert.rejects(read(bytes.subarray(0,-1),bytes.length,digest(bytes)),/pin/);
  await assert.rejects(read(Buffer.concat([bytes,Buffer.from([0])]),bytes.length,digest(bytes)),/Oversized/);
  const invalid=Buffer.from(bytes);invalid[0]^=0x17;
  await assert.rejects(read(invalid,invalid.length,digest(invalid)),/sections/);
  await assert.rejects(read(bytes,bytes.length,'b'.repeat(64)),/pin/);
});
