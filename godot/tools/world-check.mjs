// Offline cross-check of the *packed* world, not the source scene. This tests
// byte reconstruction and two-sided visual sightlines, not actual GPU pixels.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {inflateSync} from 'node:zlib';
import {BufferGeometry,BufferAttribute,DoubleSide,Ray,Vector3} from 'three';
import {MeshBVH} from 'three-mesh-bvh';
import {furnitureSpecs} from './world-furniture.mjs';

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
const lightStats = {room305:0, corridorSlabs:0, linoleum:0, ceilingLamps:0};
const review305 = root.map.operatorsReview.bounds;
function checkLighting(part, pos, _idx, finishes) {
  assert.equal(finishes.length,pos.length/3*4);
  for (let k=0, v=0; k<finishes.length; k+=4, v+=3) {
    const role=finishes[k+3];
    if (role===16) {
      assert.equal(finishes[k+2],0,'305 emitters must start off');
      for (let axis=0;axis<3;axis++) {
        assert.ok(pos[v+axis]>=review305.min[axis]-.015 && pos[v+axis]<=review305.max[axis]+.015,
          '305 circuit cannot tag a surface outside the classroom');
      }
      lightStats.room305++;
    } else if (role===244 && part.texture==='corridor_aggregate.webp') {
      assert.equal(finishes[k],107,'RC07 corridor polish uses roughness .42');
      lightStats.corridorSlabs++;
    } else if (role===224) lightStats.linoleum++;
    else if (role===32) lightStats.ceilingLamps++;
  }
}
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
    if (add) {
      const uv = arrays[3];
      add(part,new Float32Array(p.buffer,p.byteOffset,p.length/4),
        new Uint32Array(idx.buffer,idx.byteOffset,idx.length/4),arrays[5],
        uv && new Float32Array(uv.buffer,uv.byteOffset,uv.length/4));
    }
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
    if (profile===root) unpack(tile,tile.parts,(part,pos,idx,finish)=>{
      assert.ok(!part.lockerLeaf,'LAN keeps the previous locker visual behavior');
      checkLighting(part,pos,idx,finish);
    });
  }
  const expectedFurniture = profile===root.solo ? furnitureSpecs : [];
  const props = profile.furniture ?? [];
  assert.deepEqual(props.map(p=>p.id),expectedFurniture.map(p=>p.id),'Furniture IDs and mode scope');
  for (const [i,prop] of props.entries()) {
    const spec=expectedFurniture[i];
    assert.equal(prop.mass,spec.mass);
    assert.equal(prop.parts.reduce((sum,part)=>sum+part.triangles,0),spec.triangles);
    assert.equal(prop.triangles,spec.triangles);
    assert.equal(prop.parts.reduce((sum,part)=>sum+(part.solid?part.triangles:0),0),spec.solid);
    assert.equal(prop.solidTriangles,spec.solid);
    assert.equal(prop.hulls.length,spec.parts);
    assert.ok(prop.hulls.every(part=>part.length>=12 && part.length<=372 &&
      part.length%3===0 && part.every(Number.isFinite)));
    unpack(prop,prop.parts);
    triangles+=prop.triangles;
  }
  assert.equal(triangles,profile.audit.triangles);
  if (profile===root) assert.ok(lodStats.surfaces>before,'Regenerate RC07 detail LODs');
}
// Verify that no original prop triangle is duplicated in the
// published static batches or in the static colliders. Winding is immaterial.
const sKey = (read,tri,home=[0,0,0]) => [0,1,2].map(i =>
  [0,1,2].map(axis=>Math.round((read(i,axis,tri)+home[axis])*1000)).join(',')).sort().join('/');
const propTriangles=new Set();
for (const prop of root.solo.furniture) {
  const moving=new Set();
  const readIndexed=(xyz, idx)=>(point,axis,face)=>xyz[idx[face*3+point]*3+axis];
  unpack(prop,prop.parts,(_part,xyz,idx)=>{
    for (let face=0;face<idx.length/3;face++)
      moving.add(sKey(readIndexed(xyz,idx),face,prop.home));
  });
  assert.ok(moving.size>=prop.triangles*.85,'Unexpectedly duplicated prop geometry: '+prop.id);
  for (const key of moving) {
    assert.ok(!propTriangles.has(key),'Same face assigned to multiple rigid bodies: '+prop.id);
    propTriangles.add(key);
  }
  function assertNoGhost(tri, read) {
    for (let face=0;face<tri;face++) {
      if ([0,1,2].some(axis=>[0,1,2].some(i=>{
        const x = read(i,axis,face);
        return x < prop.min[axis]-.002 || x > prop.max[axis]+.002;
      }))) continue;
      assert.ok(!moving.has(sKey(read,face)),'Duplicated furniture in static world');
    }
  }
  for (const tile of root.solo.tiles) {
    if ([0,1,2].some(axis=>tile.min[axis]>prop.max[axis] || tile.max[axis]<prop.min[axis])) continue;
    unpack(tile,tile.parts,(_part,xyz,idx)=>assertNoGhost(idx.length/3,readIndexed(xyz,idx)));
    if (tile.collision) {
      const bytes=block(tile.collision);
      const xyz=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4);
      assertNoGhost(xyz.length/9,(point,axis,face)=>xyz[face*9+point*3+axis]);
    }
  }
  console.log({furniture:prop.id,distinctTriangles:moving.size,duplicateStaticTriangles:0});
}
const networkLods=lodStats.surfaces;
const count=root.solo.audit.triangles*3;
const positions=new Float32Array(count*3), indices=new Uint32Array(count);
const lockerPoints=[], lockerOwners=[], vertexKeys=new Map(), boundary=new Map();
const lockers=root.solo.interactions.covers.filter(c=>c.lockerMotion);
const expectedLockerTags=new Set(lockers.map(c=>c.lockerMotion.tag)), seenLockerTags=new Set();
assert.equal(expectedLockerTags.size,root.solo.audit.ventedLockers,'Duplicate Solo locker door tag');
for (const {lockerMotion:{pivot,angle}} of lockers) {
  assert.ok(pivot.length===3 && pivot.every(Number.isFinite),'Malformed leaf pivot');
  assert.ok(Number.isFinite(angle) && Math.abs(angle)>1 && Math.abs(angle)<1.65,'Malformed leaf travel');
}
function edge(a,b) {
  const key=Math.min(a,b)*1000000+Math.max(a,b);
  if (boundary.has(key)) boundary.delete(key);
  else boundary.set(key,[a,b]);
}
let vertices=0, corners=0;
for (const tile of [...root.solo.tiles,...(root.solo.furniture ?? [])]) unpack(tile,tile.parts,(part,pos,idx,finish,uv2)=>{
  if (tile.home) {
    pos = pos.slice();
    for (let v=0;v<pos.length;v+=3)
      for (let axis=0;axis<3;axis++) pos[v+axis] += tile.home[axis];
  }
  checkLighting(part,pos,idx,finish);
  if (part.lockerLeaf) {
    assert.ok(!part.solid && !part.glass && /^image-(22|23|24)\.png$/.test(part.texture),
      'Only the verified perforated grey leaf can move');
    assert.equal(uv2?.length,pos.length/3*2,'Missing locker tag stream');
    for (let k=0;k<idx.length;k+=3) {
      const tag=uv2[idx[k]*2];
      if (tag!==uv2[idx[k+1]*2] || tag!==uv2[idx[k+2]*2] || !expectedLockerTags.has(tag)) {
        assert.fail('Triangle mixes locker identities: '+part.texture);
      }
      seenLockerTags.add(tag);
    }
  }
  positions.set(pos,vertices*3);
  for (const id of idx) {
    assert.ok(id*3<pos.length);
    indices[corners++]=vertices+id;
  }
  if (part.lockerLeaf) {
    const ids=[];
    for (let i=0;i<pos.length;i+=3) {
      const owner=uv2[i/3*2];
      const key=owner+'/'+pos[i]+'/'+pos[i+1]+'/'+pos[i+2];
      if (!vertexKeys.has(key)) {
        vertexKeys.set(key,lockerPoints.length);
        lockerPoints.push(new Vector3().fromArray(pos,i));
        lockerOwners.push(owner);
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
assert.deepEqual(seenLockerTags,expectedLockerTags,'Every verified Solo hinge needs rendered geometry');
assert.ok(lightStats.room305>2000 && lightStats.corridorSlabs>8000 &&
  lightStats.linoleum>80 && lightStats.ceilingLamps>15000,'Missing dynamic fixtures or polished receivers');
console.log({lightingVertices:lightStats,animatedLockerLeaves:seenLockerTags.size});
console.log({decorativeIndexLODs:lodStats}); // Both profiles, not rendered frame counts.
const geo=new BufferGeometry();
geo.setAttribute('position',new BufferAttribute(positions.subarray(0,vertices*3),3));
geo.setIndex(new BufferAttribute(indices.subarray(0,corners),1));
const tree=new MeshBVH(geo);
const centres=[], centresByTag=new Map();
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
  if (component.every(j=>Math.abs(lockerPoints[j].distanceTo(centre)-.0045)<.0001)) {
    centres.push(centre);
    const owner=lockerOwners[component[0]];
    if (!centresByTag.has(owner)) centresByTag.set(owner,[]);
    centresByTag.get(owner).push(centre);
  }
}
let total=0, clear=0, usable=0, count48=0;
let levelViews=0, nearestCentreSightline=8.0;
for (const cover of lockers) {
  const eye=new Vector3(...cover.inside);
  const threshold=new Vector3(...cover.threshold);
  const out=new Vector3(...cover.entry).sub(threshold).setY(0).normalize();
  const side=new Vector3(-out.z,0,out.x);
  const direction=new Vector3();
  const own=centresByTag.get(cover.lockerMotion.tag);
  assert.ok(own?.length, 'Missing physical hole owner '+cover.id);
  const {eye:levelEye,hole:targetHole}=cover.lockerPeek;
  const level=new Vector3(...levelEye), hole=new Vector3(...targetHole);
  assert.ok(own.some(p=>p.distanceTo(hole)<.0004), 'Peek must face its own real perforation '+cover.id);
  assert.ok(hole.y>eye.y && level.clone().addScaledVector(out,.055).distanceTo(hole)<.0001,
    'Eye must be level with the hole and stay behind the door '+cover.id);
  const look=new Ray(level,out);
  const forward=tree.raycastFirst(look,DoubleSide,0,8.0)?.distance ?? 8.0;
  assert.ok(forward>=1.20, 'Blocked physical sightline '+cover.id+' after '+forward+' m');
  nearestCentreSightline=Math.min(nearestCentreSightline,forward);
  for (const [x,y] of [[-1,0],[1,0],[0,-1],[0,1]]) {
    const axis=hole.clone().addScaledVector(side,x*.002).add(new Vector3(0,y*.002,0)).sub(level).normalize();
    assert.ok(!tree.raycastFirst(new Ray(level,axis),DoubleSide,0,.2), 'Holes have a clear centre and margins '+cover.id);
  }
  const approach=level.clone().sub(eye), approachLength=approach.length();
  assert.ok(!tree.raycastFirst(new Ray(eye,approach.normalize()),DoubleSide,0,approachLength-.001),
    'Camera follows the verified path inside its own locker '+cover.id);
  levelViews++;
  let hits=0,visible=0;
  for (const hole of own) {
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
console.log({levelViews,nearestCentreSightline});
assert.equal(usable,lockers.length,'Every reviewed eye must see through its own actual vent pattern');
assert.equal(levelViews,lockers.length,'Every reviewed locker needs a level physical sightline');
