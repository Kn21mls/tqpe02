import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {Raycaster, Vector3} from 'three';
import {MeshBVH, acceleratedRaycast} from 'three-mesh-bvh';
import {removeMarkedLoungeLockerBank} from '../lounge-end-locker-bank.js';
import {loadMapScene} from '../tools/check_map_geometry.js';

test('the marked lounge bank loses only its 42 locker triangles, including collision', async () => {
  const source = Buffer.concat([0,1].map(i =>
    readFileSync(new URL('../preview-assets/room-305/school.glb.part'+i,import.meta.url))));
  const scene = await loadMapScene(source);
  const original = scene.getObjectsByProperty('isMesh',true).filter(m=>!m.isInstancedMesh && m.geometry?.index)
    .map(mesh => [mesh,mesh.geometry]);
  const canHit = new Set(['locker_steel','locker_door','locker_door_1','locker_door_2','wall_int','wall_class']);
  const candidates = original.map(([m]) => m).filter(m=>canHit.has(m.material?.name));
  const inward = new Vector3(-Math.SQRT1_2,0,-Math.SQRT1_2);
  const probe = (x,z) => {
    for(const m of candidates) {
      m.geometry.boundsTree ??= new MeshBVH(m.geometry,{indirect:true});
      m.raycast=acceleratedRaycast;
    }
    const r=new Raycaster(new Vector3(x,4.535,z).addScaledVector(inward,-.43),inward,0,1.6);
    r.firstHitOnly=true;
    return r.intersectObjects(candidates,false).map(h=>[h.object.material.name,h.distance]);
  };
  const positions=[[83.015625,34.28125],[82.73046875,34.5625],[82.44921875,34.84375]];
  const before=positions.map(c=>probe(...c));
  for(const hits of before) assert.match(hits[0][0],/^locker_/);
  assert.equal(removeMarkedLoungeLockerBank(scene),true);
  const changed={};
  for(const [mesh,geometry] of original) {
    if(mesh.geometry===geometry)continue;
    changed[mesh.material.name]=(geometry.index.count-mesh.geometry.index.count)/3;
    const prev=geometry.index.array, next=mesh.geometry.index.array;
    let i=0;
    for(let k=0;k<prev.length&&i<next.length;k+=3) {
      if(prev[k]===next[i] && prev[k+1]===next[i+1] && prev[k+2]===next[i+2])i+=3;
    }
    assert.equal(i,next.length,'other faces stay in their exact order');
  }
  assert.deepEqual(changed,{locker_steel:36,locker_door:2,locker_door_1:2,locker_door_2:2});
  for(const [i,p] of positions.entries()){
    const after=probe(...p);
    assert.deepEqual(after[0],before[i].find(([mat])=>mat==='wall_int'));
    assert.ok(after.every(([mat])=>!mat.startsWith('locker')));
  }
  const edited=original.map(([m])=>m.geometry);
  assert.equal(removeMarkedLoungeLockerBank(scene),true);
  assert.deepEqual(original.map(([m])=>m.geometry),edited);
});
