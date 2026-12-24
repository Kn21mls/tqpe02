import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Raycaster, Vector3} from 'three';
import {MeshBVH} from 'three-mesh-bvh';
import {makeFlightClearance, makeFlightMeshSweep, playerSweepHeights} from '../player-clearance.js';

const up = new Vector3(0,1,0), down = up.clone().negate(), forward = new Vector3(1,0,0);
const box = (xyz, size) => {
  const obj = new Mesh(new BoxGeometry(...size), new MeshBasicMaterial());
  obj.position.set(...xyz);
  obj.updateMatrixWorld(true);
  return obj;
};
const ray = (objects, origin, direction, far) =>
  new Raycaster(origin, direction, 0, far).intersectObjects(objects, false)[0];

test('RC07 profile reaches thin horizontal desk/rail edges previously missed by legacy rays', () => {
  const legacy = [.10, 1.62 * .56, 1.62 + .055];
  const heightCases = [.73,.78,1.06,1.10];
  for (const height of heightCases) {
    const targets = [box([.42,height,0],[.06,.046,1])];
    const intersects = heights => heights.some(y => ray(targets, new Vector3(0,y,0), forward, .55));
    assert.equal(intersects(legacy), false);
    assert.equal(intersects(playerSweepHeights(1.62,false)), true, 'walking '+height);
    assert.equal(intersects(playerSweepHeights(1.62,true)), true, 'flight '+height);
  }
  assert.ok(playerSweepHeights(.92,true).every(y => y <= .92 + .055));
});

test('flight catches an overhead tread, a table and a rail off-centre when descending', () => {
  const clear = objects => makeFlightClearance(new Vector3(),up,down,.27, (...args) => ray(objects,...args));
  const table = box([0,.73,0],[1.2,.06,.8]);
  const eyeAt = new Vector3(0,2.54,0);
  const descent = clear([table])(eyeAt,1.62,-.50);
  assert.ok(descent > -.15 && descent < -.10, descent);
  const underside = box([0,2.22,0],[.95,.18,1]);
  const ascent = clear([underside])(new Vector3(0,1.85,0),1.62,.6);
  assert.ok(Math.abs(ascent - .16)<.01, ascent);
  const edge = box([.27,.73,0],[.09,.06,.40]);
  assert.ok(clear([edge])(eyeAt,1.62,-.50) > -.15);
  assert.equal(clear([])(eyeAt,1.62,-.5),-.5);
  assert.equal(clear([])(eyeAt,1.62,.5),.5);
});

test('solid flight cannot cross thin bars between rays, even from shifted elevations', () => {
  const bars = [.73,.75,.85,1.0,1.06,1.10];
  for (const height of bars) {
    const rail = box([.60,height,0],[.035,.035,1.2]);
    rail.geometry.boundsTree = new MeshBVH(rail.geometry);
    const sweep = makeFlightMeshSweep([rail], .28);
    for (let i=0;i<20;i++) {
      const start = new Vector3(0,1.62+i*.01,0);
      assert.ok(sweep(start,1.62,.85,0,0) < .48, 'height '+height+' offset '+i);
      assert.equal(sweep(start,1.62,-.85,0,0),1);
    }
  }
});

test('flight capsule checks recent door/furniture transforms without a rebuild', () => {
  const blocker = box([.60,.8,0],[.08,1.4,.9]);
  blocker.geometry.boundsTree = new MeshBVH(blocker.geometry);
  const sweep = makeFlightMeshSweep([blocker],.28);
  const start = new Vector3(0,1.62,0);
  assert.ok(sweep(start,1.62,.7,0,0) < 1);
  blocker.position.z += 2;
  blocker.updateMatrixWorld(true);
  assert.equal(sweep(start,1.62,.7,0,0),1);
});

test('walking upper-body sweep catches a thin rail without colliding with normal risers', () => {
  const upperRail = box([.61,.85,0],[.045,.045,1.2]);
  const riser = box([.61,.09,0],[.35,.18,1.2]);
  for (const mesh of [upperRail,riser]) mesh.geometry.boundsTree = new MeshBVH(mesh.geometry);
  const start = new Vector3(0,1.62,0);
  assert.ok(makeFlightMeshSweep([upperRail],.28)(start,1.62,.8,0,0,.42) < 1);
  assert.equal(makeFlightMeshSweep([riser],.28)(start,1.62,.8,0,0,.42),1);
});

test('flight activation requires a clear full capsule, even beside a walkable step', () => {
  const step = box([.3,.09,0],[.35,.18,1.2]);
  step.geometry.boundsTree = new MeshBVH(step.geometry);
  const sweep = makeFlightMeshSweep([step],.28);
  assert.equal(sweep.isClear(new Vector3(0,1.62,0),1.62),false);
  assert.equal(sweep.isClear(new Vector3(-.45,1.62,0),1.62),true);
});

test('continuous sweep includes instanced furniture/rails and tracks changed instance transforms', () => {
  const geometry = new BoxGeometry(.035,.035,.65);
  geometry.boundsTree = new MeshBVH(geometry);
  const batch = new InstancedMesh(geometry,new MeshBasicMaterial(),2);
  batch.setMatrixAt(0,new Matrix4().makeTranslation(.6,.87,0));
  batch.setMatrixAt(1,new Matrix4().makeTranslation(.6,.87,3));
  batch.instanceMatrix.needsUpdate = true;
  batch.updateMatrixWorld(true);
  const sweep = makeFlightMeshSweep([batch],.28);
  const start = new Vector3(0,1.62,0);
  assert.ok(sweep(start,1.62,.85,0,0)<.5);
  batch.setMatrixAt(0,new Matrix4().makeTranslation(.6,.87,-2));
  batch.instanceMatrix.needsUpdate = true;
  assert.equal(sweep(start,1.62,.85,0,0),1);
});

test('a body that already brushes a wall can leave it or slide along, never press deeper', () => {
  const wall = box([0,1.5,0],[.2,3,6]);
  wall.geometry.boundsTree = new MeshBVH(wall.geometry);
  const sweep = makeFlightMeshSweep([wall],.28);
  const start = new Vector3(.35,1.62,0); // 3 cm into the wall's face at x = .1.
  assert.equal(sweep.isClear(start,1.62),false);
  for (const step of [.01,.07,.1436]) {
    assert.equal(sweep(start,1.62,step,0,0,.42),1,'away, ' + step);
    assert.equal(sweep(start,1.62,0,0,step,.42),1,'along, ' + step);
    assert.ok(sweep(start,1.62,-step,0,0,.42) * step < .001,'deeper, ' + step);
  }
});

test('a sweep tells which way a slanted rail pushes the body', () => {
  const rail = box([0,.95,0],[.05,.05,4]);
  rail.rotation.y = Math.PI / 4;
  rail.updateMatrixWorld(true);
  rail.geometry.boundsTree = new MeshBVH(rail.geometry);
  const sweep = makeFlightMeshSweep([rail],.28);
  const start = new Vector3(.45,1.62,0);
  const free = sweep(start,1.62,-.14,0,0,.42);
  assert.ok(free < 1);
  const away = sweep.wallNormal(start,1.62,-.14,0,.42);
  assert.ok(Math.abs(away.x - Math.SQRT1_2) < .02 && Math.abs(away.z + Math.SQRT1_2) < .02,away.toArray().join());
  assert.equal(sweep.wallNormal(new Vector3(3,1.62,0),1.62,-.02,0,.42),null);
});
