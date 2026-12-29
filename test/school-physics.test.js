import assert from 'node:assert/strict';
import test from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';
import {Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene, Vector3} from 'three';
import {createSchoolPhysics, preparePhysics} from '../school-physics.js';
import {createItemMesh, schoolItems} from '../school-items.js';
import {wheelSelection} from '../item-wheel.js';
import {createRoomItems} from '../room-items.js';
import {scanSchoolProps} from '../school-props.js';

test('inventory covers eight directions and all eight items have physical models', () => {
  assert.equal(wheelSelection(4, 4), -1);
  const ids = Object.keys(schoolItems);
  assert.deepEqual(ids, ['flashlight', 'plane', 'apple', 'paper', 'pencil', 'bottle', 'tennis', 'chalk']);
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

test('flashlight toggles in hand, cannot be thrown, and turns off when put away', async () => {
  await preparePhysics();
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const sandbox = createSchoolPhysics({scene, camera, meshes: [], doors: new Map(), hit: () => null});
  try {
    assert.equal(sandbox.toggleFlashlight(), false);
    assert.ok(sandbox.equip('flashlight'));
    assert.equal(sandbox.heldInfo().flashlightOn, false);
    assert.equal(sandbox.toggleFlashlight(), true);
    const beam = scene.children.find(child => child.isSpotLight);
    assert.equal(beam.visible, true);
    assert.equal(sandbox.charge(0), false);
    sandbox.throw(1000);
    assert.equal(sandbox.heldInfo().name, 'flashlight');
    assert.equal(sandbox.spawnItem('flashlight', camera.position), null);
    assert.ok(sandbox.toggleFlashlight());
    assert.equal(beam.visible, false);
    assert.ok(sandbox.toggleFlashlight());
    sandbox.drop();
    assert.equal(sandbox.heldInfo(), null);
    assert.equal(beam.visible, false);
  } finally {
    sandbox.dispose();
  }
  assert.equal(scene.children.some(child => child.isSpotLight), false);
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
    assert.equal(sandbox.grab(false), true);
    const visual = meshes.find(mesh => mesh !== floor && mesh !== desk && mesh.material === deskMaterial);
    assert.ok(visual, 'the desk turns into a rigid body');
    const start = visual.position.clone();
    assert.equal(sandbox.heldInfo()?.heavy, true);
    for (let i = 0; i < 90; i++) {
      camera.position.z -= .008;
      sandbox.update(1 / 60, 1.62, {dx:0, dz:-.008, active:true});
    }
    assert.ok(visual.position.z < start.z - .15, 'W moves held furniture forward via Rapier');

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

function pushPullFixture({wall = false, height = .375, grab = true, cooperative = false, clock} = {}) {
  const scene = new Scene(), camera = new PerspectiveCamera(), ray = new Raycaster();
  const floor = new Mesh(new BoxGeometry(20,.2,20), new MeshBasicMaterial());
  floor.position.y = -.1;
  const material = new MeshBasicMaterial(); material.name = 'desk_laminate';
  const desk = new Mesh(new BoxGeometry(1.4,.75,.7), material);
  desk.position.set(0,height,-1.3);
  const meshes = [floor,desk];
  if (wall) {
    const blocker = new Mesh(new BoxGeometry(4,2,.09), new MeshBasicMaterial());
    blocker.position.set(0,1,-2.35);
    meshes.push(blocker);
  }
  scene.add(...meshes); scene.updateMatrixWorld(true);
  camera.position.set(0,1.62,0); camera.lookAt(desk.position); camera.updateMatrixWorld(true);
  const hit = (p, dir, length) => {
    ray.set(p,dir); ray.far=length;
    return ray.intersectObjects(meshes,false)[0];
  };
  const sandbox = createSchoolPhysics({scene,meshes,camera,doors:new Map(),hit,activities:false,clock});
  if (grab) assert.equal(sandbox.grab(false, cooperative),true);
  const visual = meshes.find(mesh => mesh !== desk && mesh.material === material);
  if (grab) assert.ok(visual);
  function run(frames, intent, walk = [0,0]) {
    for(let n=0;n<frames;n++) {
      let dx = walk[0] / 60, dz = walk[1] / 60;
      const safe = sandbox.limitGripTravel(dx, dz, 1.62);
      dx *= safe; dz *= safe;
      camera.position.x += dx;
      camera.position.z += dz;
      camera.updateMatrixWorld(true);
      sandbox.update(1 / 60,1.62,intent && {dx, dz, yaw: intent.yaw, active: intent.active !== false});
    }
  }
  return {visual,sandbox,camera,run};
}

test('held heavy furniture follows actual W/S/A/D body travel without lifting', async () => {
  await preparePhysics();
  const cases = [
    ['W',{forward:1,strafe:0,yaw:0},[0,-1], [0,-1.02]],
    ['S',{forward:-1,strafe:0,yaw:0},[0,1], [0,1.02]],
    ['A',{forward:0,strafe:-1,yaw:0},[-1,0], [-1.02,0]],
    ['D',{forward:0,strafe:1,yaw:0},[1,0], [1.02,0]],
    ['W at 90°',{forward:1,strafe:0,yaw:Math.PI/2},[-1,0], [-1.02,0]],
  ];
  for (const [key,intent,desired,step] of cases) {
    const {visual,sandbox,run} = pushPullFixture();
    try {
      const before = visual.position.clone();
      run(40,{active:false,yaw:0});
      assert.ok(Math.hypot(visual.position.x-before.x,visual.position.z-before.z)<.015, 'idle hold does not push by itself');
      assert.equal(sandbox.heldInfo()?.heavy,true);
      run(65,intent,step);
      const dx=visual.position.x-before.x,dz=visual.position.z-before.z;
      assert.ok(dx*desired[0]+dz*desired[1]>.40, key+' has real directional displacement: '+[dx,dz]);
      assert.ok(Math.abs(visual.position.y-.375)<.07, key+' keeps ground height');
      assert.equal(sandbox.heldInfo()?.heavy,true);
      run(8,null);
      assert.equal(sandbox.heldInfo(),null, key+' releasing the grip detaches');
      assert.deepEqual(sandbox.drainNetworkEvents().map(row=>row.action),['grab','drop']);
    } finally {sandbox.dispose();}
  }
});

test('grounded heavy Rapier body stops at a thin wall and at the local player capsule', async () => {
  await preparePhysics();
  const wall = pushPullFixture({wall:true});
  try {
    wall.run(100,{active:true,yaw:0},[0,-.95]);
    assert.ok(wall.visual.position.z < -1.5,'desk moves toward the wall');
    assert.ok(wall.visual.position.z > -2.03,'desk centre stays in front of the .09m wall');
  } finally {wall.sandbox.dispose();}
  const player = pushPullFixture();
  try {
    player.run(4,{active:false});
    const allowed = player.sandbox.limitGripTravel(0, -1.4, 1.62);
    assert.ok(allowed > .1 && allowed < .7,'walking capsule cannot cross through compound furniture');
    assert.equal(player.sandbox.limitGripTravel(0, 1.4, 1.62),1,'walking away is unobstructed');
  } finally {player.sandbox.dispose();}
});

test('cooperative furniture has one real Rapier driver; stationary owner accepts fresh helper travel', async () => {
  await preparePhysics();
  const {visual, sandbox, run} = pushPullFixture();
  try {
    run(14, {active:false});
    const local = sandbox.gripContact().local, state = sandbox.networkState();
    const before = visual.position.clone();
    const [x, y, z, qx, qy, qz, qw] = state.pose;
    const base = {id: state.id, state: 'push', owner: 'driver', p: [x,y,z], q: [qx,qy,qz,qw]};
    const snapshot = (stamp, step) => ({...base, grips: [
      {id: 'driver', local}, {id: 'helper', local: [local[0] + .2, local[1], local[2]], step, stamp},
    ]});
    for (let n = 0; n < 5; n++) {
      sandbox.applyRemote(snapshot(60 * n, [.06,0]), 'driver');
      sandbox.applyRemote(base, 'driver'); // An event lacks the private holder list.
      run(4, {active:false});
    }
    assert.ok(visual.position.x > before.x + .16, 'helper moves the prop while the driver stands still');
    const moving = visual.position.clone();
    for (let n = 0; n < 12; n++) {
      sandbox.applyRemote(snapshot(240, [.06,0]), 'driver');
      run(4, {active:false});
    }
    assert.ok(visual.position.x < moving.x + .14, 'duplicate timestamp is not replayed as new effort');
    assert.equal(sandbox.heldInfo()?.heavy, true);
    sandbox.applyRemote({...base, owner:'helper', grips:[{id:'helper', local}]}, 'driver');
    assert.equal(sandbox.gripContact(), null, 'confirmed holder removal releases local grip');
    assert.equal(sandbox.networkState(), null);
  } finally { sandbox.dispose(); }
});

test('a helper never streams a pose until a validated handoff gives them the body', async () => {
  await preparePhysics();
  const owner = pushPullFixture(), guest = pushPullFixture({grab:false});
  try {
    const state = owner.sandbox.networkState(), local = owner.sandbox.gripContact().local;
    const object = {id: state.id, owner:'A', state:'push', p:state.pose.slice(0,3), q:state.pose.slice(3)};
    // Open the normal streamed cell before choosing the remote prop.
    guest.run(20, {active:false});
    guest.sandbox.applyRemote(object, 'B');
    assert.equal(guest.sandbox.grab(false), false);
    guest.run(1, {active:false});
    assert.equal(guest.sandbox.grab(false, true), true);
    assert.equal(guest.sandbox.networkState(), null);
    guest.sandbox.applyRemote({...object, grips:[{id:'A',local}, {id:'B',local}]}, 'B');
    guest.run(6, {active:true}, [0, .7]);
    assert.equal(guest.sandbox.networkState(), null, 'a helper never drives the owner pose');
    const moved = {...object, owner:'B', p:[object.p[0]+.1,object.p[1],object.p[2]], grips:[{id:'B',local}]};
    guest.sandbox.applyRemote(moved, 'B');
    const pose = guest.sandbox.networkState().pose;
    assert.ok(Math.abs(pose[0] - moved.p[0]) < .0001, 'new driver starts from accepted handoff pose');
  } finally { owner.sandbox.dispose(); guest.sandbox.dispose(); }
});

test('an orderly last grip release submits real coast only after idle confirmation; a new holder cancels it', async () => {
  await preparePhysics();
  let time = 0;
  const {sandbox,run} = pushPullFixture({cooperative:true,clock:() => time});
  try {
    const state = sandbox.networkState();
    const object = {id:state.id, owner:'driver', state:'push', p:state.pose.slice(0,3), q:state.pose.slice(3)};
    const local = sandbox.gripContact().local;
    sandbox.applyRemote({...object, grips:[{id:'driver', local}]},'driver');
    run(40,{active:true},[0,-.7]);
    sandbox.drop(true);
    const drop = sandbox.drainNetworkEvents().at(-1);
    assert.equal(drop.coast,true);
    assert.equal(sandbox.networkState(),null);
    assert.equal(sandbox.networkCoast(),null,'never settles before normal drop is accepted');
    const idle = {...object, owner:null, state:'idle', p:drop.pose.slice(0,3), q:drop.pose.slice(3)};
    sandbox.applyRemote(idle,'driver');
    time += 32;
    run(2,{active:false});
    const coast = sandbox.networkCoast();
    assert.ok(drop.pose[2]-coast.pose[2] > .006,'idle echo does not erase real release momentum');
    sandbox.applyRemote({...idle, owner:'guest', state:'push'},'driver');
    assert.equal(sandbox.networkCoast(),null,'new owner cancels an in-flight tail');
  } finally {sandbox.dispose();}
});

test('cooperative release expires and forced drops never claim a coast', async () => {
  await preparePhysics();
  for (const orderly of [true,false]) {
    let time = 0;
    const {sandbox,run} = pushPullFixture({cooperative:true,clock:() => time});
    try {
      const state = sandbox.networkState(), local = sandbox.gripContact().local;
      const object = {id:state.id, owner:'driver', state:'push', p:state.pose.slice(0,3), q:state.pose.slice(3)};
      sandbox.applyRemote({...object, grips:[{id:'driver',local}]},'driver');
      run(40,{active:true},[0,-.7]);
      sandbox.drop(orderly);
      const drop = sandbox.drainNetworkEvents().at(-1);
      assert.equal(drop.coast,orderly ? true : undefined);
      sandbox.applyRemote({...object, owner:null, state:'idle', p:drop.pose.slice(0,3), q:drop.pose.slice(3)},'driver');
      assert.equal(Boolean(sandbox.networkCoast()),orderly);
      time = 451;
      assert.equal(sandbox.networkCoast(),null);
    } finally {sandbox.dispose();}
  }
});

test('the heavy link cannot propel a desk before its feet have a floor contact', async () => {
  await preparePhysics();
  const {visual,sandbox,run} = pushPullFixture({height: .95});
  try {
    const initial = visual.position.clone();
    const forward = {active:true,yaw:0};
    run(9,forward,[0,-.65]);
    assert.ok(visual.position.y < initial.y-.04,'Rapier gravity advances the fall');
    assert.ok(Math.abs(visual.position.z-initial.z)<.025,'no airborne push impulse');
    assert.ok(visual.position.y < initial.y-.04,'gravity is not disabled by gripping');
  } finally {sandbox.dispose();}
});

test('walking away from a heavy piece releases its room ownership for the next player', async () => {
  await preparePhysics();
  const scene = new Scene(), camera = new PerspectiveCamera(), ray = new Raycaster();
  const floor = new Mesh(new BoxGeometry(20, .2, 20), new MeshBasicMaterial());
  floor.position.y = -.1;
  const material = new MeshBasicMaterial();
  material.name = 'desk_laminate';
  const desk = new Mesh(new BoxGeometry(1.4, .75, .7), material);
  desk.position.set(0, .375, -1.3);
  const meshes = [floor, desk];
  scene.add(...meshes);
  scene.updateMatrixWorld(true);
  camera.position.set(0, 1.62, 0);
  camera.lookAt(desk.position);
  camera.updateMatrixWorld(true);
  const hit = (point, direction, distance) => {
    ray.set(point, direction);
    ray.far = distance;
    return ray.intersectObjects(meshes, false)[0];
  };
  const sandbox = createSchoolPhysics({scene, camera, meshes, doors: new Map(), hit});
  const items = createRoomItems(hit), room = {game: {}};
  const host = {id: 'A', pose: [0, 0, 0, 0]}, guest = {id: 'B', pose: [0, 0, 0, 0]};
  const submit = (player, packet, time) => items.command(room, player, {type: 'item', ...packet}, time, true);
  try {
    assert.equal(sandbox.grab(false), true);
    const [grab] = sandbox.drainNetworkEvents();
    assert.equal(grab.action, 'grab');
    assert.equal(submit(host, grab, 0), true);
    assert.equal(submit(guest, grab, 100), false, 'cannot take a prop while A owns it');
    for (let i = 1; i <= 60; i++) {
      host.pose[2] = camera.position.z = i * .033;
      sandbox.update(1 / 60, 1.62, {dx:0, dz:0, active:false});
    }
    assert.equal(sandbox.heldInfo(), null, 'A moved beyond local push distance without pressing Drop');
    const release = sandbox.drainNetworkEvents();
    assert.deepEqual(release.map(({action, id}) => [action, id]), [['drop', grab.id]]);
    assert.equal(submit(host, release[0], 1000), true);
    assert.equal(items.snapshot(room.game).items[0].owner, null);
    assert.equal(submit(guest, grab, 1020), true, 'B can take the released prop');
  } finally { sandbox.dispose(); }
});

test('furniture streams in fixed, stays untouched on arrival, and keeps its moved pose across cell unloads', async () => {
  await preparePhysics();
  const scene = new Scene();
  const room = new MeshBasicMaterial();
  const deskMaterial = new MeshBasicMaterial();
  deskMaterial.name = 'desk_laminate';
  const floor = new Mesh(new BoxGeometry(260, .2, 30), room);
  floor.position.set(100, -.1, 0);
  const near = new Mesh(new BoxGeometry(1.4, .75, .7), deskMaterial);
  near.position.set(80, .375, -1.3);
  const quiet = new Mesh(new BoxGeometry(1.4, .75, .7), deskMaterial);
  quiet.position.set(140, .375, -1.3);
  scene.add(floor, near, quiet);
  scene.updateMatrixWorld(true);
  const meshes = [floor, near, quiet];
  const ray = new Raycaster();
  const camera = new PerspectiveCamera();
  const placeAt = x => {
    camera.position.set(x, 1.62, 0);
    camera.lookAt(x, .375, -1.3);
    camera.updateMatrixWorld(true);
  };
  placeAt(0);
  const hit = (position, direction, distance) => {
    ray.set(position, direction);
    ray.far = distance;
    return ray.intersectObjects(meshes, false)[0];
  };
  const sandbox = createSchoolPhysics({scene, meshes, doors: new Map(), camera, hit});
  const live = () => meshes.filter(mesh => mesh.material === deskMaterial && mesh !== near && mesh !== quiet);
  const run = (frames, walk = false) => {
    for (let i = 0; i < frames; i++) {
      if (walk) camera.position.z -= .008;
      sandbox.update(1 / 60, 1.62, {dx:0, dz:walk ? -.008 : 0, active:walk});
    }
  };
  try {
    assert.equal(live().length, 0, 'a desk 80 m away is still part of the map');
    placeAt(80);
    run(40);
    assert.equal(live().length, 0, 'the desk is still part of the map upon arrival');
    assert.equal(sandbox.aim()?.heavy, true);
    assert.equal(sandbox.grab(false), true);
    const desk = live()[0];
    run(90,true);
    assert.ok(desk.position.distanceTo(new Vector3(80, .375, -1.3)) > .15, 'the desk is pushed');
    sandbox.grab(false);
    run(60);
    const moved = desk.position.clone();
    placeAt(0);
    run(180);
    assert.ok(meshes.includes(desk) && desk.position.distanceTo(moved) < .001, 'a moved desk stays where it was left');
    placeAt(80);
    run(40);
    assert.ok(desk.position.distanceTo(moved) < .02, 'it is still there when the cell loads again');
    assert.ok(sandbox.stats().cells >= 1);

    placeAt(140);
    run(40);
    assert.equal(sandbox.aim()?.heavy, true);
    assert.equal(live().length, 1, 'an untouched second desk stays fixed');
    placeAt(0);
    run(240);
    assert.equal(live().length, 1, 'only the moved desk has a separate visual');
    assert.ok(quiet.geometry.index.count >= 36, 'its triangles are restored for collision and rendering');
  } finally {
    sandbox.dispose();
  }
  assert.deepEqual(scene.children, [floor, near, quiet]);
  assert.equal(near.geometry.index.count, 36);
});

test('a streamed-out furniture update appears on approach, without another packet or local grab', async () => {
  await preparePhysics();
  const scene = new Scene();
  const floor = new Mesh(new BoxGeometry(260, .2, 30), new MeshBasicMaterial());
  floor.position.set(100, -.1, 0);
  const material = new MeshBasicMaterial();
  material.name = 'table_white';
  const table = new Mesh(new BoxGeometry(1, .75, .7), material);
  table.position.set(80, .375, -1.3);
  const meshes = [floor, table];
  scene.add(...meshes);
  scene.updateMatrixWorld(true);
  const [{id}] = scanSchoolProps(meshes).entries;
  const camera = new PerspectiveCamera();
  const placeAt = x => {
    camera.position.set(x, 1.62, 0);
    camera.updateMatrixWorld(true);
  };
  placeAt(0);
  const sandbox = createSchoolPhysics({scene, meshes, doors: new Map(), camera, hit: () => null, activities: false});
  const run = (frames = 60) => { for (let i = 0; i < frames; i++) sandbox.update(1 / 60, 1.62); };
  const visual = () => meshes.find(mesh => mesh !== table && mesh.material === material);
  const moved = (x, owner = null) => ({id, owner, state: owner ? 'held' : 'idle',
    p: [x, .375, -1.3], q: [0, 0, 0, 1]});
  try {
    run();
    assert.equal(sandbox.applyRemote(moved(81.7), 'observer'), false, 'cell and body are not available yet');
    assert.equal(visual(), undefined, 'do not activate remote furniture in an unloaded cell');
    placeAt(80);
    run();
    assert.ok(visual(), 'approaching restores the moved furniture without waiting for a repeated snapshot');
    assert.ok(Math.abs(visual().position.x - 81.7) < .01);
    assert.equal(table.geometry.index.count, 0, 'the original map furniture is not duplicated');

    placeAt(0);
    run();
    assert.equal(sandbox.applyRemote(moved(82.5, 'teammate'), 'observer'), false, 'later updates also wait for a detached body');
    assert.equal(sandbox.applyRemote(moved(83), 'observer'), false, 'release replaces the preceding queued held pose');
    placeAt(80);
    run();
    assert.ok(Math.abs(visual().position.x - 83) < .01, 'a previously converted table restores the latest pose');
  } finally { sandbox.dispose(); }
});

test('a paper plane glides well beyond the ballistic range of a heavier item thrown just as hard', async () => {
  await preparePhysics();
  const scene = new Scene();
  const material = new MeshBasicMaterial();
  const floor = new Mesh(new BoxGeometry(60, .2, 400), material);
  floor.position.set(0, -.1, -150);
  // A low ceiling keeps the sandbox from building a basketball hoop in the flight path.
  const ceiling = new Mesh(new BoxGeometry(60, .2, 400), material);
  ceiling.position.set(0, 3.2, -150);
  scene.add(floor, ceiling);
  scene.updateMatrixWorld(true);
  const meshes = [floor, ceiling];
  const ray = new Raycaster();
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.6, 0);
  camera.lookAt(0, 1.75, -10);
  camera.updateMatrixWorld(true);
  const distances = [];
  const sandbox = createSchoolPhysics({
    scene, meshes, doors: new Map(), camera,
    hit(position, direction, distance) { ray.set(position, direction); ray.far = distance; return ray.intersectObjects(meshes, false)[0]; },
    onPlane: distance => { if (distance != null) distances.push(distance); },
  });
  try {
    assert.ok(sandbox.equip('plane'));
    const plane = scene.children.at(-1);
    assert.equal(sandbox.charge(0), true);
    sandbox.throw(800);
    let furthest = 0;
    for (let i = 0; i < 900 && !distances.length; i++) {
      sandbox.update(1 / 60, 1.6);
      furthest = Math.max(furthest, -plane.position.z);
    }
    assert.ok(distances.length, 'the flight ends and is reported');
    assert.ok(distances[0] > 10, 'a full-power throw glides more than 10 m: ' + distances[0]);
    assert.ok(distances[0] < 60, 'it does not fly forever: ' + distances[0]);
    assert.ok(furthest > 10, 'it really travelled forward: ' + furthest);
  } finally {
    sandbox.dispose();
    material.dispose();
    floor.geometry.dispose();
    ceiling.geometry.dispose();
  }
});

test('mid-weight furniture can be thrown more slowly, and the carried piece can be pushed away or turned', async () => {
  await preparePhysics();
  const scene = new Scene();
  const room = new MeshBasicMaterial();
  const chairMaterial = new MeshBasicMaterial();
  chairMaterial.name = 'chair_beech';
  const floor = new Mesh(new BoxGeometry(20, .2, 20), room);
  floor.position.y = -.1;
  const chair = new Mesh(new BoxGeometry(.45, .85, .45), chairMaterial);
  chair.position.set(0, .425, -1.2);
  scene.add(floor, chair);
  scene.updateMatrixWorld(true);
  const meshes = [floor, chair];
  const ray = new Raycaster();
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.62, 0);
  camera.lookAt(0, .5, -1.2);
  camera.updateMatrixWorld(true);
  const sandbox = createSchoolPhysics({
    scene, meshes, doors: new Map(), camera,
    hit(position, direction, distance) { ray.set(position, direction); ray.far = distance; return ray.intersectObjects(meshes, false)[0]; },
  });
  try {
    assert.equal(sandbox.grab(false), true);
    const visual = meshes.find(mesh => mesh.material === chairMaterial && mesh !== chair);
    assert.ok(visual);
    for (let i = 0; i < 60; i++) sandbox.update(1 / 60, 1.62);
    const near = visual.position.distanceTo(camera.position);
    assert.equal(sandbox.adjustHold({distance: .6}), true);
    for (let i = 0; i < 90; i++) sandbox.update(1 / 60, 1.62);
    assert.ok(visual.position.distanceTo(camera.position) > near + .3, 'the carried chair moves further away');
    const facing = visual.quaternion.clone();
    sandbox.adjustHold({turn: Math.PI / 2});
    sandbox.update(1 / 60, 1.62);
    assert.ok(visual.quaternion.angleTo(facing) < .08, 'no instantaneous jump through a neighbour');
    for (let i = 0; i < 55; i++) sandbox.update(1 / 60, 1.62);
    assert.ok(Math.abs(visual.quaternion.dot(facing)) < .9, 'the carried chair turns');
    assert.equal(sandbox.charge(0), true);
    sandbox.throw(800);
    camera.lookAt(0, .5, -1.2);
    assert.equal(sandbox.heldInfo(), null);
  } finally {
    sandbox.dispose();
  }
});

// These four initial spins all reproduced drift beyond 1.5 m on main.
test('adjacent ragdoll segments do not collide through their spherical joints', async (t) => {
  await preparePhysics();
  const original = RAPIER.World.prototype.createImpulseJoint;
  const joints = [];
  t.mock.method(RAPIER.World.prototype, 'createImpulseJoint', function (...args) {
    const joint = original.apply(this, args);
    joints.push(joint);
    return joint;
  });
  const scene = new Scene(), camera = new PerspectiveCamera();
  const sandbox = createSchoolPhysics({scene, camera, meshes: [], doors: new Map(), hit() { return null; }});
  try {
    assert.equal(sandbox.startRagdoll({feet: new Vector3()}), true);
    assert.equal(joints.length, 8);
    assert.ok(joints.every(joint => !joint.contactsEnabled()),
      'configure the real Rapier joints, not an unused property on the descriptors');
  } finally {
    sandbox.dispose();
  }
});

test('a slow browser can recover after the real-time ragdoll watchdog', async () => {
  await preparePhysics();
  const scene = new Scene(), camera = new PerspectiveCamera();
  let time = 100;
  const sandbox = createSchoolPhysics({
    scene, camera, meshes: [], doors: new Map(), hit() { return null; }, clock: () => time,
  });
  try {
    assert.equal(sandbox.startRagdoll({feet: new Vector3()}), true);
    for (let tick = 0; tick < 5; tick++) sandbox.update(.02, 1.62);
    assert.equal(sandbox.ragdollReady(), false, 'a freshly started fall must not snap upright');
    time += 4_501;
    sandbox.update(.02, 1.62);
    assert.equal(sandbox.ragdollReady(), true, 'elapsed real time is sufficient after a few actual physics steps');
  } finally {
    sandbox.dispose();
  }
});

test('ragdoll recovery chooses clear shoulder space beside an overhanging shelf', async () => {
  await preparePhysics();
  const scene = new Scene(), camera = new PerspectiveCamera();
  let time = 0;
  const sandbox = createSchoolPhysics({
    scene, camera, meshes: [], doors: new Map(), clock: () => time,
    // Model just the relevant top/bottom faces: a clear center ray at x=0
    // and a shelf .23 m to its right. The floor itself is continuous.
    hit(position, direction, range) {
      if (Math.abs(direction.y) < .99) return null;
      if (position.x >= .20 && position.x <= .26) {
        const distance = (1.82 - position.y) / direction.y;
        if (distance > 0 && distance < range) return {distance};
      }
      return direction.y < -.99 && position.y < range && position.y >= 0
        ? {point: new Vector3(position.x, 0, position.z)} : null;
    },
  });
  try {
    sandbox.startRagdoll({feet: new Vector3()});
    // Use the public Rapier recovery interface, without a rendered frame.
    // A carried body maintains its anchor, isolating the clearance check.
    sandbox.moveRagdollAnchor([0, 0, 0], true);
    time = 4501;
    for (let step = 0; step < 8; step++) sandbox.update(1 / 60, 1.62);
    sandbox.moveRagdollAnchor([0, 0, 0], false);
    const spot = sandbox.ragdollStandingSpot();
    assert.ok(spot, 'a nearby recovery point is available');
    assert.ok(Math.abs(spot.x) > .28, 'the center-only recovery point is skipped');
  } finally {
    sandbox.dispose();
  }
});

for (const seed of [null, 67, 85, 131, 219]) test('a jointed ragdoll falls, follows the head and recovers near the drop: ' + (seed ?? 'random'), async (t) => {
  if (seed) {
    let value = Math.imul(seed, 25795667) >>> 0;
    t.mock.method(Math, 'random', () => (value = (Math.imul(1664525, value) + 1013904223) >>> 0) / 2 ** 32);
  }
  await preparePhysics();
  const scene = new Scene();
  const material = new MeshBasicMaterial();
  const floor = new Mesh(new BoxGeometry(40, .2, 40), material);
  floor.position.y = -.1;
  const ceiling = new Mesh(new BoxGeometry(40, .2, 40), material);
  ceiling.position.y = 3.2;
  scene.add(floor, ceiling);
  scene.updateMatrixWorld(true);
  const meshes = [floor, ceiling];
  const ray = new Raycaster();
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.62, 0);
  camera.lookAt(0, 1.6, -5);
  camera.updateMatrixWorld(true);
  const sandbox = createSchoolPhysics({
    scene, meshes, doors: new Map(), camera,
    hit(position, direction, distance) { ray.set(position, direction); ray.far = distance; return ray.intersectObjects(meshes, false)[0]; },
  });
  const headPosition = new Vector3(), headTurn = camera.quaternion.clone();
  try {
    const before = scene.children.length;
    assert.equal(sandbox.startRagdoll({feet: new Vector3(0, 0, 0), yaw: 0, velocity: new Vector3(0, 0, -3), impulse: new Vector3(0, 1.5, -4)}), true);
    assert.equal(sandbox.startRagdoll({feet: new Vector3(0, 0, 0)}), false, 'only one ragdoll at a time');
    assert.ok(sandbox.stats().ragdoll);
    let lowest = 9, reached = null;
    for (let i = 0; i < 420; i++) {
      sandbox.update(1 / 60, 1.62);
      assert.ok(sandbox.ragdollPose(headPosition, headTurn));
      assert.ok(Number.isFinite(headPosition.x + headPosition.y + headPosition.z));
      lowest = Math.min(lowest, headPosition.y);
      if (sandbox.ragdollReady() && !reached) reached = headPosition.clone();
    }
    assert.ok(reached, 'the body settles and is ready to get up');
    assert.ok(lowest > .04 && lowest < .6, 'the head ends up near the floor, not inside it: ' + lowest);
    assert.ok(reached.z < -1, 'the fall carried the body forward: ' + reached.z);
    assert.equal(sandbox.moveRagdollAnchor([2, 0, 0], true), true);
    sandbox.ragdollPose(headPosition, headTurn);
    const anchored = headPosition.clone();
    assert.equal(sandbox.moveRagdollAnchor([3, .3, 2], true), true);
    for (let i = 0; i < 30; i++) sandbox.update(1 / 60, 1.62);
    sandbox.ragdollPose(headPosition, headTurn);
    assert.ok(headPosition.distanceTo(anchored.add(new Vector3(1, .3, 2))) < .001,
      'disabled contact bodies keep the accepted relative pose when carried');
    assert.equal(sandbox.moveRagdollAnchor([3, 0, 2], false), true);
    for (let i = 0; i < 120; i++) sandbox.update(1 / 60, 1.62);
    const spot = sandbox.endRagdoll();
    assert.ok(Math.hypot(spot.x - 3, spot.z - 2) < (seed ? 1.21 : 1.5), 'recovery remains near the accepted drop anchor');
    assert.ok(Math.abs(spot.y) < .05, 'stands on the floor: ' + spot.y);
    assert.ok(Number.isFinite(spot.yaw));
    assert.equal(sandbox.stats().ragdoll, false);
    assert.equal(scene.children.length, before, 'all ragdoll meshes are removed');
    assert.equal(sandbox.ragdollActive(), false);
  } finally {
    sandbox.dispose();
  }
});

test('an item dropped into the waste bin is counted once, one that misses it is not', async () => {
  await preparePhysics();
  const scene = new Scene();
  const material = new MeshBasicMaterial();
  const floor = new Mesh(new BoxGeometry(30, .2, 30), material);
  floor.position.y = -.1;
  const ceiling = new Mesh(new BoxGeometry(30, .2, 30), material);
  ceiling.position.y = 5;
  scene.add(floor, ceiling);
  scene.updateMatrixWorld(true);
  const meshes = [floor, ceiling];
  const ray = new Raycaster();
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.6, 0);
  camera.lookAt(0, 1.6, -5);
  camera.updateMatrixWorld(true);
  const counts = [];
  const sandbox = createSchoolPhysics({
    scene, meshes, doors: new Map(), camera,
    hit(position, direction, distance) { ray.set(position, direction); ray.far = distance; return ray.intersectObjects(meshes, false)[0]; },
    onBin: count => counts.push(count),
  });
  try {
    // The bin stands 2.8 m away along the first clear heading, 0.8 rad from straight ahead.
    const bin = new Vector3(0, 0, -1).applyAxisAngle(new Vector3(0, 1, 0), .8).multiplyScalar(2.8);
    sandbox.spawnItem('apple', new Vector3(bin.x + 2, 1.2, bin.z + 2));
    sandbox.spawnItem('apple', new Vector3(bin.x, 1.1, bin.z));
    for (let i = 0; i < 180; i++) sandbox.update(1 / 60, 1.6);
    assert.deepEqual(counts, [1], 'only the apple that fell in counts');
    for (let i = 0; i < 120; i++) sandbox.update(1 / 60, 1.6);
    assert.deepEqual(counts, [1], 'resting inside the bin does not count again');
    assert.equal(sandbox.spawnItem('nonsense', bin), null);
  } finally {
    sandbox.dispose();
    material.dispose();
    floor.geometry.dispose();
    ceiling.geometry.dispose();
  }
});

function furnitureScene(build, settings = {}) {
  const scene = new Scene();
  const floorMaterial = new MeshBasicMaterial();
  const floor = new Mesh(new BoxGeometry(30, .2, 30), floorMaterial);
  floor.position.y = -.1;
  scene.add(floor);
  const named = (name, x, y, z, w, h, d) => {
    const material = new MeshBasicMaterial();
    material.name = name;
    const mesh = new Mesh(new BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    scene.add(mesh);
    return mesh;
  };
  const extra = build(named);
  scene.updateMatrixWorld(true);
  const meshes = [floor, ...extra];
  const ray = new Raycaster();
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.62, 0);
  camera.lookAt(0, .5, -1.3);
  camera.updateMatrixWorld(true);
  const original = new Set(scene.children);
  const sandbox = createSchoolPhysics({
    scene, meshes, doors: new Map(), camera, ...settings,
    hit(position, direction, distance) { ray.set(position, direction); ray.far = distance; return ray.intersectObjects(meshes, false)[0]; },
  });
  return {scene, meshes, sandbox, camera, floor, pieces: () => scene.children.filter(child => !original.has(child) && (child.isGroup || /chair_beech|leather_red|desk_laminate/.test(child.material?.name ?? '')))};
}

test('a chair made of a seat, a back and a separate steel frame moves as one piece', async () => {
  await preparePhysics();
  const {sandbox, pieces, scene, camera} = furnitureScene(named => [
    named('chair_beech', 0, .47, -1.3, .5, .04, .5),
    named('chair_beech', 0, .69, -1.52, .5, .4, .04),
    named('steel_legs', 0, .225, -1.3, .5, .45, .5),
  ]);
  try {
    assert.equal(pieces().length, 0, 'the source chair stays at rest at entry');
    assert.equal(sandbox.grab(false), true);
    const made = pieces();
    assert.equal(made.length, 1, 'one prop, not three');
    assert.equal(made[0].children.length, 3, 'seat, back and frame travel together');
    assert.deepEqual(sandbox.pieces(), {pieces: 1, shared: 0, large: 0, small: 0, incomplete: 0});
    camera.lookAt(0, .5, -3);
    camera.updateMatrixWorld(true);
    const start = made[0].position.clone();
    for (let i = 0; i < 80; i++) sandbox.update(1 / 60, 1.62);
    assert.ok(made[0].position.distanceTo(start) > .05, 'the whole chair is carried');
    assert.equal(sandbox.charge(0), true);
    sandbox.throw(800);
    assert.equal(sandbox.heldInfo(), null);
    for (let i = 0; i < 60; i++) sandbox.update(1 / 60, 1.62);
    for (const child of made[0].children) {
      assert.ok(child.position.length() < 1e-9, 'parts keep their place inside the chair');
      assert.ok(child.getWorldPosition(new Vector3()).distanceTo(made[0].position) < 1e-6);
    }
  } finally {
    sandbox.dispose();
  }
  assert.equal(scene.children.length, 4, 'floor and the three source meshes remain');
});

test('the gap between a seat and its back still picks up the chair, empty air beside it does not', async () => {
  await preparePhysics();
  const {sandbox, camera} = furnitureScene(named => [
    named('chair_beech', 0, .47, -1.3, .5, .04, .5),
    named('chair_beech', 0, .75, -1.54, .5, .3, .02),
    named('chair_beech', -.24, .6, -1.54, .02, .3, .02),
    named('chair_beech', .24, .6, -1.54, .02, .3, .02),
    named('steel_legs', 0, .225, -1.3, .5, .45, .5),
  ]);
  const aim = (x, y, z) => { camera.lookAt(x, y, z); camera.updateMatrixWorld(true); return sandbox.aim()?.name ?? null; };
  try {
    camera.position.set(0, .9, 0);
    assert.equal(aim(0, .56, -1.6), 'chair_beech');
    assert.equal(aim(.6, .56, -1.6), null);
    assert.equal(aim(0, 1.3, -1.6), null);
  } finally {
    sandbox.dispose();
  }
});

test('a carried chair is drawn closer at a wall and lost only when the wall comes between', async () => {
  await preparePhysics();
  const {sandbox, pieces, camera} = furnitureScene(named => [
    named('chair_beech', 0, .47, -1.3, .5, .04, .5),
    named('chair_beech', 0, .69, -1.52, .5, .4, .04),
    named('steel_legs', 0, .225, -1.3, .5, .45, .5),
    named('wall_paint', 4, 1.5, 0, .2, 3, 12),
  ]);
  const look = (x, z, tx, ty, tz, frames) => {
    for (let i = 0; i < frames; i++) {
      camera.position.x += Math.sign(x - camera.position.x) * Math.min(.03, Math.abs(x - camera.position.x));
      camera.position.z = z;
      camera.lookAt(tx, ty, tz);
      camera.updateMatrixWorld(true);
      sandbox.update(1 / 60, 1.62);
    }
  };
  try {
    assert.equal(sandbox.grab(false), true);
    look(0, 0, 4, 1.5, 0, 60);
    look(2.95, 0, 9, 1.5, 0, 260); // Close to the wall for more than two seconds.
    assert.ok(sandbox.heldInfo(), 'still in hand at the wall');
    assert.ok(pieces()[0].position.x < 3.9, 'and on this side of it: ' + pieces()[0].position.x);
    camera.position.x = 5.5; // Around the corner without it.
    look(5.5, 0, 0, 1.5, 0, 90);
    assert.equal(sandbox.heldInfo(), null, 'a wall in between takes it');
  } finally {
    sandbox.dispose();
  }
});

test('a sofa of five touching parts is one heavy piece; two sofas bridged by one frame stay put', async () => {
  await preparePhysics();
  const sofa = furnitureScene(named => [
    named('leather_red', 0, .1, -1.6, 1.8, .2, .8),
    named('leather_red', -.45, .3, -1.6, .9, .2, .7),
    named('leather_red', .45, .3, -1.6, .9, .2, .7),
    named('leather_red', -.95, .35, -1.6, .1, .5, .8),
    named('leather_red', .95, .35, -1.6, .1, .5, .8),
  ]);
  try {
    assert.equal(sofa.pieces().length, 0);
    sofa.camera.position.set(0, 1.2, -.7);
    sofa.camera.lookAt(0, .35, -1.6);
    sofa.camera.updateMatrixWorld(true);
    assert.equal(sofa.sandbox.aim()?.heavy, true, 'a sofa is pushed, not carried');
    assert.equal(sofa.sandbox.grab(false), true);
    assert.equal(sofa.pieces().length, 1);
    const [whole] = sofa.pieces();
    assert.equal(whole.children.length, 5);
    const start = whole.position.clone();
    for (let i = 0; i < 30; i++) {
      sofa.camera.position.z -= .008;
      sofa.sandbox.update(1 / 60, 1.62, {dx:0, dz:-.008, active:true});
    }
    assert.ok(whole.position.distanceTo(start) > .02);
  } finally {
    sofa.sandbox.dispose();
  }
  const shared = furnitureScene(named => [
    named('leather_red', -1.2, .3, -1.8, 1, .4, .8),
    named('leather_red', 1.2, .3, -1.8, 1, .4, .8),
    named('steel', 0, .3, -1.8, 1.6, .15, .1),
  ]);
  try {
    assert.equal(shared.pieces().length, 0, 'sofas bridged into one oversized piece stay static');
    assert.equal(shared.sandbox.pieces().large, 1);
  } finally {
    shared.sandbox.dispose();
  }
});

test('a hit wakes only the fixed furniture struck by the projectile', async () => {
  await preparePhysics();
  const {sandbox, pieces} = furnitureScene(named => [
    named('chair_beech', 0, .425, -2.2, .45, .85, .45),
    named('chair_beech', 2, .425, -2.2, .45, .85, .45),
  ]);
  try {
    for (let i = 0; i < 30; i++) sandbox.update(1 / 60, 1.62);
    assert.equal(sandbox.stats().awakeFurniture, 0);
    assert.equal(pieces().length, 0);
    assert.ok(sandbox.spawnItem('apple', new Vector3(0, .46, -.7), new Vector3(0, 1.2, -9)));
    for (let i = 0; i < 35; i++) sandbox.update(1 / 60, 1.62);
    assert.equal(pieces().length, 1);
    assert.ok(pieces()[0].position.z < -2.2);
  } finally {
    sandbox.dispose();
  }
});

test('a forgotten spawned item is removed after the idle time once it is out of view, school furniture never is', async () => {
  await preparePhysics();
  let now = 0;
  const scene = new Scene();
  const material = new MeshBasicMaterial();
  const floor = new Mesh(new BoxGeometry(60, .2, 60), material);
  floor.position.y = -.1;
  const deskMaterial = new MeshBasicMaterial();
  deskMaterial.name = 'desk_laminate';
  const desk = new Mesh(new BoxGeometry(1.4, .75, .7), deskMaterial);
  desk.position.set(0, .375, -2);
  scene.add(floor, desk);
  scene.updateMatrixWorld(true);
  const meshes = [floor, desk];
  const ray = new Raycaster();
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.6, 0);
  camera.lookAt(0, 1.6, -10);
  camera.updateMatrixWorld(true);
  const sandbox = createSchoolPhysics({
    scene, meshes, doors: new Map(), camera, cleanupAfter: 5000, clock: () => now,
    hit(position, direction, distance) { ray.set(position, direction); ray.far = distance; return ray.intersectObjects(meshes, false)[0]; },
  });
  const run = (frames, step) => { for (let i = 0; i < frames; i++) { now += step; sandbox.update(1 / 60, 1.6); } };
  try {
    // One apple on the floor behind the player, one in front of the camera; a third is carried.
    sandbox.spawnItem('apple', new Vector3(0, .5, 3));
    sandbox.spawnItem('apple', new Vector3(0, .5, -5));
    assert.equal(sandbox.stats().temporary, 2);
    run(120, 25);                                    // they land and settle
    run(40, 50);                                     // 2 s more: still within the idle time
    assert.equal(sandbox.stats().temporary, 2, 'nothing goes early');
    run(60, 200);                                    // well past 5 s idle
    assert.equal(sandbox.stats().temporary, 1, 'the one behind the player is gone, the visible one stays');
    run(10, 61000);                                  // a minute longer in view: it shrinks away
    run(30, 100);
    assert.equal(sandbox.stats().temporary, 0, 'even a visible forgotten item is eventually shrunk away');
    assert.ok(meshes.includes(desk) && scene.children.includes(desk), 'school furniture is never removed');
    // A held item is never removed, however long it is held.
    assert.ok(sandbox.equip('tennis'));
    run(60, 20000);
    assert.equal(sandbox.stats().temporary, 1, 'the held item stays');
  } finally {
    sandbox.dispose();
    material.dispose();
    floor.geometry.dispose();
  }
});

test('rescuing a fading ball on a heavy desk restores its visual size when held and dropped', async () => {
  await preparePhysics();
  let now = 0;
  const {sandbox,camera} = furnitureScene(named => [
    named('desk_laminate', 0, .375, -1.4, 1.4, .75, .7),
  ], {cleanupAfter:5000, clock:() => now});
  const step = (frames, ms) => {
    for (let i = 0; i < frames; i++) {
      now += ms;
      sandbox.update(1 / 60, 1.62);
    }
  };
  try {
    const ball = sandbox.spawnItem('tennis', new Vector3(0, .92, -1.4));
    const natural = ball.scale.clone();
    step(120, 20);
    assert.ok(ball.position.y > .75 && ball.position.y < .86, 'desk provides actual Rapier support');
    camera.lookAt(ball.position);
    camera.updateMatrixWorld(true);
    step(1, 66_000); // idle in view; begin, rather than skip, the visible cleanup fade
    step(1, 200);    // halfway through the cleanup
    assert.ok(ball.scale.x > .3 && ball.scale.x < .7, 'ball was shrinking before the grab');
    assert.equal(sandbox.grab(false), true, 'ordinary view ray can recover it');
    assert.equal(sandbox.heldInfo().name, 'tennis');
    assert.ok(ball.scale.equals(natural), 'picked-up visual returns to collider scale in the same frame');
    sandbox.drop();
    step(40, 20);
    assert.ok(ball.scale.equals(natural), 'dropping it again does not resume the old fade');
    assert.equal(sandbox.stats().temporary, 1);
  } finally { sandbox.dispose(); }
});

test('a desk pivots progressively around a fixed palm without snapping, hovering, or leaving a live motor', async () => {
  await preparePhysics();
  const {visual,sandbox,run} = pushPullFixture();
  try {
    run(10,{active:false});
    const anchor = sandbox.gripContact(), start = visual.quaternion.clone();
    assert.equal(sandbox.adjustHold({turn: Math.PI/4}), true);
    assert.ok(start.angleTo(visual.quaternion)<.002);
    run(1,{active:false});
    assert.ok(start.angleTo(visual.quaternion)<.09);
    run(62,{active:false});
    const angle = start.angleTo(visual.quaternion);
    assert.ok(angle>.56 && angle<.96, 'real rotation in radians '+angle);
    assert.deepEqual(sandbox.gripContact().local,anchor.local);
    assert.ok(Math.abs(visual.position.y-.375)<.02);
    assert.ok(Math.hypot(...sandbox.gripContact().world.map((p,i)=>p-anchor.world[i]))<.17);
    sandbox.drop(true);
    assert.equal(sandbox.adjustHold({turn:-1}),false);
    assert.equal(sandbox.gripContact(),null);
  } finally { sandbox.dispose(); }
});
