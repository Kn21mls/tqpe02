import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene, Vector3} from 'three';
import {createSchoolPhysics, preparePhysics} from '../school-physics.js';

test('a grabbed basketball gains momentum on release, bounces off a wall, and is cleaned up on exit', async () => {
  await preparePhysics();
  const scene = new Scene();
  const material = new MeshBasicMaterial();
  const floor = new Mesh(new BoxGeometry(18, .2, 18), material);
  floor.position.y = -.1;
  const wall = new Mesh(new BoxGeometry(18, 4, .15), material);
  wall.position.set(0, 2, -2);
  scene.add(floor, wall);
  scene.updateMatrixWorld(true);
  const meshes = [floor, wall];
  const ray = new Raycaster();
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.62, 0);
  camera.lookAt(0, .15, -1);
  camera.updateMatrixWorld(true);
  const hit = (position, direction, distance) => {
    ray.set(position, direction);
    ray.far = distance;
    return ray.intersectObjects(meshes, false)[0];
  };
  const sandbox = createSchoolPhysics({scene, meshes, doors: new Map(), camera, hit});
  try {
    const ball = meshes[2];
    assert.ok(ball);
    assert.equal(sandbox.grab(true), true);
    for (let i = 0; i < 90; i++) sandbox.update(1 / 60, 1.62);
    const height = ball.position.y;
    assert.ok(height > .3);
    camera.lookAt(new Vector3(0, height, -3));
    camera.updateMatrixWorld(true);
    assert.equal(sandbox.charge(0), true);
    sandbox.throw(800);
    let nearestWall = ball.position.z;
    for (let i = 0; i < 40; i++) {
      sandbox.update(1 / 60, 1.62);
      nearestWall = Math.min(nearestWall, ball.position.z);
    }
    assert.ok(nearestWall < -1.5 && nearestWall > -2);
    assert.ok(ball.position.z > nearestWall + .1);
  } finally {
    sandbox.dispose();
  }
  assert.deepEqual(meshes, [floor, wall]);
  assert.deepEqual(scene.children, [floor, wall]);
});
