import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {Raycaster, Vector3} from 'three';
import {MeshBVH, acceleratedRaycast} from 'three-mesh-bvh';
import {loadMapScene} from '../tools/check_map_geometry.js';
import {DoorSwings, installDoors, pairedRoomLeaf, roomDoorKeys} from '../doors.js';
import {fitLibraryEntrance, registerLibraryDoors} from '../structural-library.js';
import {recessLk3Entrance} from '../lk3-recess.js';

test('RC07 local library preview replaces unfinished opening without touching stock doors',async () => {
  const source=Buffer.concat(await Promise.all([0,1].map(i=>readFile(new URL('../preview-assets/room-305/school.glb.part'+i,import.meta.url)))));
  const scene=await loadMapScene(source);
  const original=installDoors(scene,{extended:true,room305:true});
  const before=roomDoorKeys(original);
  const entry=fitLibraryEntrance(scene);
  assert.ok(entry);
  assert.equal(fitLibraryEntrance(scene),entry);
  assert.equal(entry.relocated,10);
  registerLibraryDoors(original,entry);
  const after=roomDoorKeys(original);
  for (const [key,hinge] of before) assert.equal(after.get(key),hinge);
  assert.equal(after.size,before.size+2);
  assert.equal(pairedRoomLeaf(entry.leaves[0]),entry.leaves[1]);
  // Mirrors tour.js initialization: register the new library pair first.
  // The existing atrium recess must still find its two specific LK3 hinges.
  const libraryRest=entry.leaves.map(h=>h.matrixWorld.toArray());
  assert.equal(recessLk3Entrance(scene,original),true);
  assert.ok(scene.getObjectByName('RC07 LK3 panel return'));
  for(const [i,h] of entry.leaves.entries())assert.deepEqual(h.matrixWorld.toArray(),libraryRest[i]);


  const relevant=[];
  scene.traverse(mesh=>{
    if (!mesh.isMesh || mesh.isInstancedMesh) return;
    mesh.geometry.computeBoundingBox();
    const b=mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
    if (b.min.x>121 || b.max.x<116 || b.min.z>69 || b.max.z<66) return;
    mesh.geometry.boundsTree=new MeshBVH(mesh.geometry,{indirect:true});
    mesh.raycast=acceleratedRaycast;
    relevant.push(mesh);
  });
  const sight = (y,z,far=3) => {
    const r=new Raycaster(new Vector3(116,y,z),new Vector3(1,0,0),0,far); r.firstHitOnly=true;
    return r.intersectObjects(relevant,false)[0];
  };
  assert.match(sight(2.65,67.75).object.name,/continuous plaster header/);
  for(const z of [67.15,67.55,68.0,68.27]) assert.match(sight(1.55,z).object.name,/oak leaf/);
  const [left,right]=entry.leaves, swings=new DoorSwings();
  swings.toggle(left,1);
  assert.equal(swings.update(.56,false,()=>false),true);
  assert.ok(swings.isOpen(left));
  assert.ok(left.rotation.y>1.5 && right.rotation.y < -1.5);
  // 58 cm of clearance around the center line, from shin to head, with
  // both leaves inward and the old shelf no longer behind the door.
  for(const y of [.2,.78,1.1,1.55,1.85]) for(const z of [67.44,67.73,68.02]) {
    assert.equal(sight(y,z,4.3),undefined,`blocked at player height ${y}, lane ${z}`);
  }
  swings.toggle(right,-1);
  swings.update(.56,false,()=>false);
  assert.ok(!swings.isOpen(left));
  assert.match(sight(.9,67.75).object.name,/oak leaf/);
});
