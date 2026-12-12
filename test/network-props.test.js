import assert from 'node:assert/strict';
import test from 'node:test';
import {Mesh, MeshBasicMaterial, BoxGeometry, PerspectiveCamera, Raycaster, Scene, Vector3} from 'three';
import {createSchoolPhysics, preparePhysics, stablePropId} from '../school-physics.js';

function room() {
  const scene = new Scene();
  const floorMaterial = new MeshBasicMaterial();
  const floor = new Mesh(new BoxGeometry(24, .2, 24), floorMaterial);
  floor.position.y = -.1;
  const chairMaterial = new MeshBasicMaterial();
  chairMaterial.name = 'chair_beech';
  const chair = new Mesh(new BoxGeometry(.45, .85, .45), chairMaterial);
  chair.position.set(0, .425, -1.3);
  scene.add(floor, chair);
  scene.updateMatrixWorld(true);
  const meshes = [floor, chair];
  const ray = new Raycaster();
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.62, 0);
  camera.lookAt(0, .425, -1.3);
  camera.updateMatrixWorld(true);
  const visual = () => scene.children.find(child => child !== floor && child !== chair && child.material === chairMaterial);
  const sandbox = createSchoolPhysics({
    scene, meshes, doors: new Map(), camera,
    hit(position, direction, distance) {
      ray.set(position, direction);
      ray.far = distance;
      return ray.intersectObjects(meshes, false)[0];
    },
  });
  const run = (frames = 1) => { for (let i = 0; i < frames; i++) sandbox.update(1 / 60, 1.62, true); };
  return {scene, meshes, chair, chairMaterial, camera, sandbox, visual, run};
}

test('piece IDs follow the map, not the session', () => {
  const id = stablePropId('chair_beech', new Vector3(1, 2, 3));
  assert.equal(id, stablePropId('chair_beech', new Vector3(1.000001, 2, 3)), 'tiny matrix noise keeps the ID');
  assert.notEqual(id, stablePropId('chair_beech', new Vector3(1.5, 2, 3)), 'a different piece gets a different ID');
  assert.notEqual(id, stablePropId('desk_laminate', new Vector3(1, 2, 3)));
  assert.ok(id.length <= 40);
  assert.match(id, /^chair_beech#/);
});

test('a grab reports its ID and pose, and a remote hold takes the piece over', async () => {
  await preparePhysics();
  const world = room();
  try {
    world.run(20);
    const aimed = world.sandbox.aim();
    assert.ok(aimed?.id, 'the aimed piece has a stable ID');
    assert.equal(world.sandbox.grab(false), true);
    const [grab] = world.sandbox.drainNetworkEvents();
    assert.equal(grab.action, 'grab');
    assert.equal(grab.id, aimed.id);
    assert.equal(grab.heavy, false);
    assert.equal(grab.pose.length, 7);

    // The holder lets go; the room authority says another player took it.
    world.sandbox.drop();
    const [drop] = world.sandbox.drainNetworkEvents();
    assert.equal(drop.action, 'drop');
    assert.equal(drop.id, aimed.id);

    const remote = {id: aimed.id, state: 'held', owner: 'peer', p: [.4, 1.2, -1.2], q: [0, 0, 0, 1]};
    assert.equal(world.sandbox.applyRemote(remote), true);
    world.run(2);
    const visual = world.visual();
    assert.ok(visual.position.distanceTo(new Vector3(.4, 1.2, -1.2)) < .05, 'the piece follows the owner: ' + visual.position.toArray());
    world.camera.lookAt(.4, 1.2, -1.2);
    world.camera.updateMatrixWorld(true);
    world.run(2);
    assert.equal(world.sandbox.aim()?.remote, true);
    assert.equal(world.sandbox.grab(false), false, 'a remote-owned piece cannot be snatched');

    assert.equal(world.sandbox.applyRemote({...remote, state: 'idle', owner: null, p: [.4, .425, -1.2]}), true);
    world.run(10);
    assert.ok(world.visual().position.y < .8, 'an idle piece returns to normal physics');
  } finally {
    world.sandbox.dispose();
  }
});

test('a refused grab cannot wake another player’s parked light furniture', async () => {
  await preparePhysics();
  const world = room();
  try {
    world.run(20);
    const id = world.sandbox.aim().id;
    const pose = [.4, 1.2, -1.2];
    const remote = {id, owner:'peer', state:'held', p:pose, q:[0,0,0,1]};
    assert.equal(world.sandbox.applyRemote(remote, 'observer'), true);
    world.run(4);
    world.camera.position.x = 100;
    world.run(70);
    world.camera.position.x = 0;
    world.camera.lookAt(...pose);
    world.camera.updateMatrixWorld(true);
    world.run(70);
    assert.ok(world.visual().position.distanceTo(new Vector3(...pose)) < .01);
    assert.equal(world.sandbox.aim()?.remote, true);
    assert.equal(world.sandbox.grab(false), false, 'owner has not released the chair');
    assert.deepEqual(world.sandbox.drainNetworkEvents(), []);
    world.run(24);
    assert.ok(world.visual().position.distanceTo(new Vector3(...pose)) < .01, 'the refused interaction does not drop the chair on this client');

    assert.equal(world.sandbox.applyRemote({...remote, owner:null, state:'idle'}, 'observer'), true);
    world.run(45);
    assert.ok(world.visual().position.y < .6, 'the later accepted release does restore gravity');
  } finally { world.sandbox.dispose(); }
});

test('a thrown piece reports its velocity, and a round reset returns every piece home', async () => {
  await preparePhysics();
  const world = room();
  try {
    world.run(20);
    const id = world.sandbox.aim().id;
    assert.equal(world.sandbox.grab(false), true);
    world.sandbox.drainNetworkEvents();
    world.camera.lookAt(0, .425, -6);
    world.camera.updateMatrixWorld(true);
    assert.equal(world.sandbox.charge(0), true);
    world.sandbox.throw(800);
    const [thrown] = world.sandbox.drainNetworkEvents();
    assert.equal(thrown.action, 'throw');
    assert.equal(thrown.id, id);
    assert.ok(Math.hypot(...thrown.velocity) > 1, 'the authority receives a capped velocity');

    world.sandbox.resetProps();
    world.run(2);
    assert.ok(world.visual().position.distanceTo(new Vector3(0, .425, -1.3)) < .08, 'the piece is back at its authored place');
  } finally {
    world.sandbox.dispose();
  }
});

test('a delivered crate uses ordinary Rapier pickup, carry, drop and round cleanup', async () => {
  await preparePhysics();
  const world = room();
  try {
    const id = 'chaos-crate:blue', pose = [1,.145,-.85];
    const item = {id, p: pose, q: [0,0,0,1], owner: null, state:'idle'};
    world.run(20);
    const before = world.scene.children.length;
    assert.equal(world.sandbox.applyRemote(item, 'host'), true);
    world.run(6);
    assert.equal(world.scene.children.length, before+1);
    world.camera.lookAt(...pose);
    world.camera.updateMatrixWorld(true);
    assert.equal(world.sandbox.aim()?.id,id);
    assert.equal(world.sandbox.grab(false),true);
    const [grab] = world.sandbox.drainNetworkEvents();
    assert.deepEqual([grab.id,grab.action,grab.heavy],[id,'grab',false]);
    world.camera.position.x += .6;
    world.run(15);
    assert.equal(world.sandbox.networkState()?.id,id);
    assert.ok(world.sandbox.networkState().pose[0] > 1.05);
    world.sandbox.drop();
    const [drop] = world.sandbox.drainNetworkEvents();
    assert.deepEqual([drop.id,drop.action],[id,'drop']);
    world.sandbox.resetProps();
    assert.equal(world.scene.children.length, before);
    assert.equal(world.sandbox.holdsItem(id),false);
  } finally { world.sandbox.dispose(); }
});

for (const destination of [100, -5, null]) test(`round reset restores cross-cell furniture (${destination === null ? 'live' : destination < 0 ? 'detached, home loaded' : 'detached, home unloaded'})`, async () => {
  await preparePhysics();
  const world = room();
  try {
    world.run(20);
    const id = world.sandbox.aim().id;
    // Position the observing camera so both cells are streamed in, then follow
    // the server's moved pose across the x=24 boundary.
    world.camera.position.x = 15;
    world.run(30);
    const moved = {id, state:'held', owner:'first-driver', p:[25,.425,-1.3], q:[0,0,0,1]};
    assert.equal(world.sandbox.applyRemote(moved, 'host'), true);
    world.run(4);
    assert.ok(world.visual().position.x > 24.9, 'first-round moved pose crossed the cell boundary');
    const loadedBodies = world.sandbox.stats().physicsBodies;
    if (destination !== null) {
      world.camera.position.x = destination;
      for (let i = 0; i < 12 && world.sandbox.stats().physicsBodies === loadedBodies; i++) world.run(20);
      assert.equal(world.sandbox.stats().physicsBodies, loadedBodies - 1, 'streamed out furniture lost its Rapier body');
      assert.ok(world.visual().position.x > 24.9, 'streaming alone remembers the within-round move');
    }

    world.sandbox.resetProps();
    world.camera.position.x = 0;
    world.run(30);
    if (destination !== null) assert.equal(Boolean(world.visual()), false, 'second round should use the untouched authored mesh');
    else {
      assert.ok(Math.abs(world.visual().position.x) < .02, 'live furniture keeps its body at the authored home');
      assert.equal(world.sandbox.stats().frozen, 1,
        'a previously moving chair is fixed again until an interaction in the new round');
    }
    assert.equal(world.sandbox.aim()?.id, id);
    assert.equal(world.sandbox.applyRemote({...moved, p:[.35,.425,-1.3], state:'held', owner:'next-driver'}, 'host'), true,
      'new authority snapshot must use a new body, not the disposed visual');
    world.run(2);
    assert.ok(Math.abs(world.visual().position.x - .35) < .03);
    world.sandbox.resetProps();
    world.run(2);
    assert.equal(world.sandbox.grab(false), true, 'same authored ID can be grabbed in the new round');
    const [grab] = world.sandbox.drainNetworkEvents();
    assert.ok(grab.id === id && Math.abs(grab.pose[0]) < .01, 'reports authored home, not last round’s pose');
  } finally {
    world.sandbox.dispose();
  }
});
