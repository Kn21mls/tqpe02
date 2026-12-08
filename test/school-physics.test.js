import assert from 'node:assert/strict';
import test from 'node:test';
import {Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene, Vector3} from 'three';
import {createSchoolPhysics, preparePhysics} from '../school-physics.js';
import {createItemMesh, schoolItems} from '../school-items.js';
import {wheelSelection} from '../item-wheel.js';

test('inventory covers eight directions and all eight items have physical models', () => {
  assert.equal(wheelSelection(4, 4), -1);
  const ids = Object.keys(schoolItems);
  assert.equal(ids.length, 8);
  ids.forEach((id, i) => {
    const angle = i * Math.PI / 4;
    assert.equal(wheelSelection(40 * Math.sin(angle), -40 * Math.cos(angle)), i);
    const mesh = createItemMesh(id);
    assert.ok(mesh.geometry.attributes.position.count > 8);
    assert.ok(mesh.geometry.attributes.color.count > 8);
    assert.ok(schoolItems[id].mass > 0);
    mesh.geometry.dispose();
    mesh.material.dispose();
  });
});

test('a portable item leaves the hand and collides with school geometry away from the spawn', async () => {
  await preparePhysics();
  const scene = new Scene();
  const material = new MeshBasicMaterial();
  const floor = new Mesh(new BoxGeometry(80, .2, 30), material);
  floor.position.set(20, -.1, 0);
  const wall = new Mesh(new BoxGeometry(8, 4, .1), material);
  wall.position.set(32, 2, -2.2);
  scene.add(floor, wall);
  scene.updateMatrixWorld(true);
  const meshes = [floor, wall];
  const ray = new Raycaster();
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.6, 0);
  const impacts = [];
  const sandbox = createSchoolPhysics({
    scene, meshes, doors: new Map(), camera,
    hit(position, direction, distance) { ray.set(position, direction); ray.far = distance; return ray.intersectObjects(meshes, false)[0]; },
    onImpact: (_strength, _pan, profile) => impacts.push(profile),
  });
  try {
    camera.position.x = 32;
    camera.updateMatrixWorld(true);
    assert.ok(sandbox.equip('tennis'));
    const ball = scene.children.at(-1);
    assert.ok(ball.position.x > camera.position.x + .1 && ball.position.z < -.4);
    assert.equal(sandbox.charge(0), true);
    sandbox.throw(800);
    let closest = 0;
    for (let i = 0; i < 65; i++) {
      sandbox.update(1 / 60, 1.6);
      closest = Math.min(closest, ball.position.z);
    }
    assert.equal(sandbox.heldInfo(), null);
    assert.ok(closest < -1.8 && closest > -2.22, 'the ball reaches the wall and cannot pass through it: ' + closest);
    assert.ok(ball.position.z > closest + .25, 'the ball bounces back');
    assert.ok(impacts.includes(schoolItems.tennis.tone));
  } finally {
    sandbox.dispose();
    material.dispose();
    floor.geometry.dispose();
    wall.geometry.dispose();
  }
});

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
  const impacts = [];
  const sandbox = createSchoolPhysics({scene, meshes, doors: new Map(), camera, hit, onImpact: strength => impacts.push(strength)});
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
    assert.ok(impacts.length >= 1, 'the wall hit is audible');
  } finally {
    sandbox.dispose();
  }
  assert.deepEqual(meshes, [floor, wall]);
  assert.deepEqual(scene.children, [floor, wall]);
});

test('heavy furniture is pushed along the floor and blocks a door leaf', async () => {
  await preparePhysics();
  const scene = new Scene();
  const room = new MeshBasicMaterial();
  const deskMaterial = new MeshBasicMaterial();
  deskMaterial.name = 'desk_laminate';
  const floor = new Mesh(new BoxGeometry(20, .2, 20), room);
  floor.position.y = -.1;
  const desk = new Mesh(new BoxGeometry(1.4, .75, .7), deskMaterial);
  desk.position.set(0, .375, -1.3);
  scene.add(floor, desk);
  scene.updateMatrixWorld(true);
  const meshes = [floor, desk];
  const ray = new Raycaster();
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.62, 0);
  camera.lookAt(0, .375, -1.3);
  camera.updateMatrixWorld(true);
  const hit = (position, direction, distance) => {
    ray.set(position, direction);
    ray.far = distance;
    return ray.intersectObjects(meshes, false)[0];
  };
  const sandbox = createSchoolPhysics({scene, meshes, doors: new Map(), camera, hit});
  try {
    const visual = meshes.find(mesh => mesh !== floor && mesh !== desk && mesh.material === deskMaterial);
    assert.ok(visual, 'the desk turns into a rigid body');
    const start = visual.position.clone();
    assert.equal(sandbox.grab(false), true);
    assert.equal(sandbox.heldInfo()?.heavy, true);
    for (let i = 0; i < 90; i++) sandbox.update(1 / 60, 1.62, true);
    assert.ok(visual.position.distanceTo(start) > .15, 'holding E moves the desk');

    const hinge = new Group();
    hinge.position.copy(visual.position);
    hinge.userData.leafBounds = new Box3(new Vector3(0, 0, -.06), new Vector3(1.4, 1.8, .06));
    hinge.updateMatrixWorld(true);
    assert.equal(sandbox.doorBlocked(hinge), true);
    hinge.position.set(0, 0, 12);
    hinge.updateMatrixWorld(true);
    assert.equal(sandbox.doorBlocked(hinge), false);

    const ball = meshes.find(mesh => mesh.geometry?.type === 'SphereGeometry');
    assert.ok(ball, 'the basketball exists');
    // Keep the desk outside this sweep so the assertion isolates the ball.
    hinge.position.copy(ball.position).x += 1.1;
    hinge.userData.leafBounds.translate(new Vector3(-1.2, 0, 0));
    hinge.updateMatrixWorld(true);
    assert.equal(sandbox.doorBlocked(hinge), false, 'a light ball never jams a door');
  } finally {
    sandbox.dispose();
  }
  assert.deepEqual(scene.children, [floor, desk]);
});
