import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {Raycaster, Vector3} from 'three';
import {MeshBVH, acceleratedRaycast} from 'three-mesh-bvh';
import {DoorSwings, installDoors, isPairedAtriumLeaf, pairedRoomLeaf, pairRoomDoors, roomDoorKeys} from '../doors.js';
import {lk3Frame, recessLk3Entrance} from '../lk3-recess.js';
import {loadMapScene} from '../tools/check_map_geometry.js';

const source = () => Buffer.concat([0,1].map(i =>
  readFileSync(new URL('../preview-assets/room-305/school.glb.part'+i,import.meta.url))));
const near = (a,b) => Math.abs(a-b) < 1e-6;
const lowerMaterials = new Set(['wall_int','wall_class','wall_stair','skirting']);
const down = new Vector3(0,-1,0);

test('the isolated LK3 recess leaves the stock stair wall below the existing landing and keeps the upper opening solid', async () => {
  const model = await loadMapScene(source());
  const doors = installDoors(model,{extended:true,room305:true});
  const {origin,across,inward} = lk3Frame(model);
  const point = (u,h,d) => origin.clone().addScaledVector(across,u).addScaledVector(inward,d).add(new Vector3(0,h,0));
  const screen = new Raycaster();
  screen.firstHitOnly = true;
  const cast = (list,origin,dir,max) => {
    screen.set(origin,dir); screen.far = max;
    return screen.intersectObjects(list,false)[0];
  };
  const collect = filters => {
    const list = [];
    model.traverse(mesh => {
      if (!mesh.isMesh || !mesh.geometry?.index || mesh.isInstancedMesh || !filters(mesh)) return;
      if (!mesh.geometry.boundsTree) mesh.geometry.boundsTree = new MeshBVH(mesh.geometry,{indirect:true});
      mesh.raycast = acceleratedRaycast;
      list.push(mesh);
    });
    return list;
  };
  const signature = list => {
    const values = [];
    for (let h=-4.5;h<-1.54;h+=.08) for (let d=.10;d<4.6;d+=.08) {
      const hit = cast(list,point(-3.65,h,d),across,1.8);
      values.push(hit ? [+hit.distance.toFixed(5),hit.object.material.name] : null);
    }
    return values;
  };
  const stairs = () => collect(m => !doors.has(m) && lowerMaterials.has(m.material?.name));
  const before = stairs(), lower = signature(before);
  const sameShell = before.filter(m => m.material.name === 'wall_stair').map(m => [m,m.geometry,m.matrixWorld.toArray()]);
  assert.ok(sameShell.length);
  assert.ok(lower.length > 2000);
  assert.equal(recessLk3Entrance(model,doors,{preserveStair:true}),true);
  assert.deepEqual(signature(stairs()),lower,'existing stair wall and lower landing are not stretched');
  for (const [mesh,geometry,matrix] of sameShell) {
    assert.equal(mesh.geometry,geometry);
    assert.deepEqual(mesh.matrixWorld.toArray(),matrix);
  }
  const nearby = collect(() => true);
  const pair = Array.from(new Set(doors.values())).filter(isPairedAtriumLeaf)
    .sort((a,b) => a.getWorldPosition(new Vector3()).dot(across) - b.getWorldPosition(new Vector3()).dot(across));
  assert.equal(pair.length,2);
  const [left,right] = pair;
  assert.equal(pairedRoomLeaf(left),right);
  const sample = (u,h) => cast(nearby,point(u,h,-2.49),inward,3.56);
  for (const u of [-3.2,-2.92,-2.7,-2.38]) for (const h of [-1.39,-.45,.34]) {
    const hit = sample(u,h);
    assert.equal(doors.get(hit?.object),u < -2.8 ? left : right);
  }
  const floor = cast(nearby,point(-3.10,-1.34,1.05),down,.30);
  assert.ok(floor,'front landing continues naturally across the model threshold');

  const keysBefore = [...roomDoorKeys(doors)];
  const local = new DoorSwings({independentAtrium:() => true});
  const open = (hinge,side) => {
    local.toggle(hinge,side);
    local.update(.56,false,() => false);
  };
  open(left,1);
  assert.ok(near(left.rotation.y,Math.PI/2));
  assert.equal(right.rotation.y,0);
  assert.equal(local.isOpen(left),true);
  assert.equal(local.isOpen(right),false);
  assert.equal(sample(-3.1,-.45),undefined);
  assert.equal(doors.get(sample(-2.53,-.45)?.object),right);
  open(right,-1);
  assert.ok(near(left.rotation.y,Math.PI/2));
  assert.ok(near(right.rotation.y,-Math.PI/2));
  for (const h of [-1.39,-.45,.34]) for (const u of [-3.25,-3.03,-2.81,-2.59,-2.37]) {
    assert.equal(sample(u,h),undefined,'no phantom collision with both leaves open');
  }
  open(left,1);
  assert.equal(left.rotation.y,0);
  assert.ok(near(right.rotation.y,-Math.PI/2),'closing one leaf does not touch its neighbour');
  assert.deepEqual([...roomDoorKeys(doors)],keysBefore,'existing door keys and identities remain pinned');
  const online = new DoorSwings();
  online.setSignedOpen(right,false,true);
  online.toggle(right,-1);
  online.update(.56,false,() => false);
  assert.ok(near(left.rotation.y,Math.PI/2) && near(right.rotation.y,-Math.PI/2));
});

test('local LK3 independence does not unpair another verified double door', async () => {
  const {Group,Box3} = await import('three');
  const a = new Group(), b = new Group();
  for(const h of [a,b]) {
    h.userData.roomDoor = true;
    h.userData.leafBounds = new Box3(new Vector3(),new Vector3(.64,2.04,.035));
  }
  pairRoomDoors(a,b);
  const local = new DoorSwings({independentAtrium:() => true});
  local.toggle(a,1);
  local.update(.56,false,() => false);
  assert.ok(near(a.rotation.y,Math.PI/2) && near(b.rotation.y,-Math.PI/2));
});
