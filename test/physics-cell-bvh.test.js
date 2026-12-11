import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene} from 'three';
import {computeBoundsTree} from 'three-mesh-bvh';
import {createSchoolPhysics, preparePhysics} from '../school-physics.js';

test('streamed BVH wall still stops and returns a thrown ball at a cell boundary', async () => {
  await preparePhysics();
  const scene = new Scene();
  const material = new MeshBasicMaterial();
  const floor = new Mesh(new BoxGeometry(48, .2, 28, 24, 1, 12), material);
  floor.position.set(24, -.1, 0);
  const wall = new Mesh(new BoxGeometry(10, 4, .2, 30, 8, 1), material);
  wall.position.set(24, 2, -2.2);
  scene.add(floor, wall);
  scene.updateMatrixWorld(true);
  const meshes = [floor, wall];
  for (const mesh of meshes) computeBoundsTree.call(mesh.geometry, {maxLeafTris: 4});
  const camera = new PerspectiveCamera();
  camera.position.set(24, 1.62, 0);
  const ray = new Raycaster();
  const sandbox = createSchoolPhysics({scene, meshes, doors: new Map(), camera,
    hit(position, direction, distance) {
      ray.set(position, direction);
      ray.far = distance;
      return ray.intersectObjects(meshes, false)[0];
    },
  });
  try {
    for (let i = 0; i < 10; i++) sandbox.update(1 / 60, 1.62);
    assert.equal(sandbox.equip('tennis'), true);
    const ball = scene.children.at(-1);
    assert.equal(sandbox.charge(0), true);
    sandbox.throw(800);
    let closest = ball.position.z;
    for (let i = 0; i < 65; i++) {
      sandbox.update(1 / 60, 1.62);
      closest = Math.min(closest, ball.position.z);
    }
    assert.ok(closest < -1.8 && closest > -2.2, 'ball hits the boundary wall');
    assert.ok(ball.position.z > closest + .25, 'ball bounces back');
  } finally {
    sandbox.dispose();
    floor.geometry.dispose();
    wall.geometry.dispose();
    material.dispose();
  }
});
