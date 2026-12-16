// Offline cross-check of the *packed* world, not the source scene. This tests
// byte reconstruction and two-sided visual sightlines, not actual GPU pixels.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {inflateSync} from 'node:zlib';
import {BufferGeometry,BufferAttribute,DoubleSide,Ray,Vector3} from 'three';
import {MeshBVH} from 'three-mesh-bvh';

const read=name=>readFileSync(new URL('../assets/world/generated/'+name,import.meta.url));
const root=JSON.parse(read('index.json'));
const digest=data=>createHash('sha256').update(data).digest('hex');
for (const [file,hash] of Object.entries(root.hashes)) assert.equal(digest(read(file)),hash,file);
function block({file,rawBytes,delta}) {
  const data=inflateSync(read(file));
  if (!delta) {
    assert.equal(data.length,rawBytes,file);
    return data;
  }
  const base=inflateSync(read(delta.base)), parts=[];
  let cursor=0;
  assert.equal(base.length,delta.length);
  for (let i=0;i<delta.ops.length;i+=2) {
    const src=delta.ops[i], size=delta.ops[i+1];
    if (src===-1) {
      parts.push(data.subarray(cursor,cursor+size));
      cursor+=size;
    } else parts.push(base.subarray(src,src+size));
  }
  const result=Buffer.concat(parts);
  assert.equal(data.length,cursor,file);
  assert.equal(result.length,rawBytes,file);
  assert.equal(digest(result),delta.sha256,file);
  return result;
}
const lodStats = {surfaces:0, full:0, reduced:0};
function unpack(tile,parts,add) {
  const data=block(tile);
  let at=0;
  function word() { const n=data.readUInt32LE(at); at+=4; return n; }
  assert.equal(word(),28);
  assert.equal(word(),parts.length);
  for (const part of parts) {
    assert.equal(word(),28);
    assert.equal(word(),part.lod ? 8 : 7);
    const arrays=[];
    for (const bytes of [12,12,8,8,16,1,4]) {
      if (word()===0) { arrays.push(null); continue; }
      const size=word()*bytes;
      arrays.push(data.subarray(at,at+size));
      at+=size;
    }
    const p=arrays[0],idx=arrays[6];
    assert.equal(idx.length,part.triangles*12);
    if (part.lod) {
      assert.ok(tile.id && tile.id!=='shell' && !part.glass && !part.solid && !part.texture);
      assert.ok(part.lod.error>0 && part.lod.error<=.012);
      assert.ok(part.lod.triangles>0 && part.lod.triangles<part.triangles);
      assert.equal(word(),30); // PackedInt32Array; no duplicated vertex streams
      const size=word();
      assert.equal(size,part.lod.triangles*3);
      for (let i=0;i<size;i++) assert.ok(word()<p.length/12);
      lodStats.surfaces++;
      lodStats.full+=part.triangles;
      lodStats.reduced+=part.lod.triangles;
    }
    add?.(part,new Float32Array(p.buffer,p.byteOffset,p.length/4),new Uint32Array(idx.buffer,idx.byteOffset,idx.length/4));
  }
  assert.equal(data.length,at,tile.file);
}
for (const profile of [root,root.solo]) {
  const before=lodStats.surfaces;
  let triangles=profile.doors.leaves.reduce((sum,leaf)=>sum+leaf.triangles,0);
  unpack(profile.doors,profile.doors.leaves.flatMap(d=>d.parts));
  for (const tile of profile.tiles) {
    if (tile.collision) block(tile.collision);
    assert.equal(tile.parts.reduce((sum,part)=>sum+part.triangles,0),tile.triangles);
    triangles+=tile.triangles;
    if (profile===root) unpack(tile,tile.parts);
  }
  assert.equal(triangles,profile.audit.triangles);
  if (profile===root) assert.ok(lodStats.surfaces>before,'Regenerate RC07 detail LODs');
}
const networkLods=lodStats.surfaces;
const count=root.solo.audit.triangles*3;
const positions=new Float32Array(count*3), indices=new Uint32Array(count);
const lockerPoints=[], vertexKeys=new Map(), boundary=new Map();
function edge(a,b) {
  const key=Math.min(a,b)*1000000+Math.max(a,b);
  if (boundary.has(key)) boundary.delete(key);
  else boundary.set(key,[a,b]);
}
let vertices=0, corners=0;
for (const tile of root.solo.tiles) unpack(tile,tile.parts,(part,pos,idx)=>{
  positions.set(pos,vertices*3);
  for (const id of idx) {
    assert.ok(id*3<pos.length);
    indices[corners++]=vertices+id;
  }
  if (!part.solid && /^image-(22|23|24)\.png$/.test(part.texture)) {
    const ids=[];
    for (let i=0;i<pos.length;i+=3) {
      const key=pos[i]+'/'+pos[i+1]+'/'+pos[i+2];
      if (!vertexKeys.has(key)) {
        vertexKeys.set(key,lockerPoints.length);
        lockerPoints.push(new Vector3().fromArray(pos,i));
      }
      ids.push(vertexKeys.get(key));
    }
    for (let i=0;i<idx.length;i+=3) {
      const a=ids[idx[i]], b=ids[idx[i+1]], c=ids[idx[i+2]];
      edge(a,b); edge(b,c); edge(c,a);
    }
  }
  vertices+=pos.length/3;
});
assert.ok(lodStats.surfaces>networkLods,'Solo retains detail LODs');
console.log({decorativeIndexLODs:lodStats}); // Both profiles, not rendered frame counts.
const geo=new BufferGeometry();
geo.setAttribute('position',new BufferAttribute(positions.subarray(0,vertices*3),3));
geo.setIndex(new BufferAttribute(indices.subarray(0,corners),1));
const tree=new MeshBVH(geo);
const centres=[];
const visited=new Set();
// Closed decagonal boundary loops are the actual openings; merge exact
// float32 vertices at tile edges, then ignore the rectangular outer frame.
const adjacency=new Map();
for (const [a,b] of boundary.values()) {
  if (!adjacency.has(a)) adjacency.set(a,[]);
  if (!adjacency.has(b)) adjacency.set(b,[]);
  adjacency.get(a).push(b);
  adjacency.get(b).push(a);
}
for (const id of adjacency.keys()) {
  if (visited.has(id)) continue;
  const component=[], queue=[id];
  while (queue.length) {
    const point=queue.pop();
    if (visited.has(point)) continue;
    visited.add(point);
    component.push(point);
    queue.push(...adjacency.get(point));
  }
  if (component.length!==10) continue;
  const centre=new Vector3();
  for (const point of component) centre.add(lockerPoints[point]);
  centre.multiplyScalar(.1);
  if (component.every(j=>Math.abs(lockerPoints[j].distanceTo(centre)-.0045)<.0001)) centres.push(centre);
}
let total=0, clear=0, usable=0, count48=0;
const lockers=root.solo.interactions.covers.filter(c=>c.inside);
for (const cover of lockers) {
  const eye=new Vector3(...cover.inside);
  const threshold=new Vector3(...cover.threshold);
  const out=threshold.clone().sub(eye).normalize();
  const side=new Vector3(-out.z,0,out.x);
  const direction=new Vector3();
  let hits=0,visible=0;
  for (const hole of centres) {
    if (hole.distanceToSquared(threshold)>1.4) continue;
    direction.subVectors(hole,threshold);
    if (Math.abs(direction.dot(out)+.08)>.012 || Math.abs(direction.dot(side))>.149) continue;
    hits++; total++;
    direction.subVectors(hole,eye);
    const length=direction.length();
    const pitch=Math.asin(direction.y/length);
    const blocked=tree.raycastFirst(new Ray(eye,direction.normalize()),DoubleSide,0,length+.025);
    if (!blocked) {
      clear++;
      if (Math.abs(cover.peekPitch-pitch)<.52) visible++;
    }
  }
  if (hits===48) count48++;
  if (visible>0) usable++;
}
console.log({tiles:root.tiles.length+root.solo.tiles.length,lockers:lockers.length,centres:centres.length,count48,total,clear,usable});
assert.equal(usable,lockers.length,'Every reviewed eye must see through its own actual vent pattern');
