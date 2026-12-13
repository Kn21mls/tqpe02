import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene} from 'three';
import {createSchoolPhysics, preparePhysics} from '../school-physics.js';
import {createLocalAchievements} from '../local-achievements.js';
import {createTennisVolley} from '../tennis-volley.js';
import {createWallTennis, tennisContact} from '../wall-tennis.js';

test('an actual wall reflection is distinguished from floor and grazing contacts', () => {
  const entering = {x: 0, y: -2, z: -6};
  const exiting = {x: 0, y: -2, z: 3};
  assert.equal(tennisContact({x: 0, y: 0, z: -1}, entering, exiting), 'wall');
  assert.equal(tennisContact({x: 0, y: 0, z: 1}, entering, entering), null);
  assert.equal(tennisContact({x: 0, y: 1, z: 0}, entering, {...entering, y: 1}), 'ground');
  assert.equal(tennisContact({x: 0, y: 1, z: 0}, {...entering, y: 2}, exiting), null);
});

test('one return per throw, one floor bounce after a return, immediate restart and bounded streak', () => {
  let last;
  const tennis = createWallTennis(status => { last = status; });
  tennis.select();
  tennis.launch();
  tennis.impact('wall');
  tennis.impact('wall');
  tennis.impact('ground');
  assert.deepEqual(last, {streak: 1, phase: 'returned'});
  tennis.retrieve();
  tennis.launch();
  tennis.impact('wall');
  assert.deepEqual(last, {streak: 2, phase: 'returned'});
  tennis.impact('ground');
  tennis.impact('ground');
  assert.deepEqual(last, {streak: 0, phase: 'miss'});
  tennis.retrieve();
  tennis.launch();
  assert.equal(tennis.tick(8), false);
  assert.deepEqual(last, {streak: 0, phase: 'miss'});
  tennis.select();
  assert.deepEqual(last, {streak: 0, phase: 'ready'});
  for (let i = 0; i < 1010; i++) {
    tennis.retrieve();
    tennis.launch();
    tennis.impact('wall');
  }
  assert.deepEqual(last, {streak: 999, phase: 'returned'});
});

test('Free Play tennis scores real Rapier wall bounces and reselect resets without leaving old balls', async () => {
  await preparePhysics();
  const scene = new Scene();
  const material = new MeshBasicMaterial();
  const floor = new Mesh(new BoxGeometry(16, .2, 16), material);
  floor.position.y = -.1;
  const wall = new Mesh(new BoxGeometry(6, 4, .1), material);
  wall.position.set(0, 2, -2.2);
  scene.add(floor, wall);
  scene.updateMatrixWorld(true);
  const meshes = [floor, wall];
  const ray = new Raycaster();
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.6, 0);
  camera.updateMatrixWorld(true);
  let activeTime = 0;
  const status = [], data = new Map();
  const storage = () => ({getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)});
  const progress = createLocalAchievements({storage, clock:()=>1000});
  const drill = createTennisVolley({storage, now:()=>activeTime,
    onFinish: evidence => progress.observe('tennisVolley', evidence)});

  drill.start();
  const sandbox = createSchoolPhysics({
    scene, meshes, doors: new Map(), camera,
    hit(position, direction, distance) { ray.set(position, direction); ray.far = distance; return ray.intersectObjects(meshes, false)[0]; },
    onTennis: state => status.push(state), onTennisVolley: drill.observe,
  });
  try {
    assert.equal(sandbox.equip('tennis'), true);
    const ball = scene.children.at(-1);
    assert.equal(sandbox.charge(0), true);
    sandbox.throw(800);
    for (let i = 0; i < 80 && status.at(-1).streak === 0; i++) {
      sandbox.update(1 / 60, 1.6);
      activeTime += 1000 / 60;
    }
    assert.deepEqual(status.at(-1), {streak: 1, phase: 'returned'});
    for (let i = 0; i < 15; i++) sandbox.update(1 / 60, 1.6);
    camera.lookAt(ball.position);
    camera.updateMatrixWorld(true);
    assert.equal(sandbox.grab(false), true);
    assert.deepEqual(status.at(-1), {streak: 1, phase: 'ready'});
    assert.deepEqual(drill.state(), {phase:'running',catches:1}, 'the same real Rapier ball was caught before floor contact');
    for (let shot = 2; shot <= 3; shot++) {
      camera.lookAt(0, 1.6, -2.2);
      camera.updateMatrixWorld(true);
      assert.equal(sandbox.charge(0), true);
      sandbox.throw(800);
      for (let i = 0; i < 80 && status.at(-1).streak < shot; i++) {
        sandbox.update(1 / 60, 1.6);
        activeTime += 1000 / 60;
      }
      assert.deepEqual(status.at(-1), {streak:shot, phase:'returned'});
      for (let i = 0; i < 15; i++) {
        sandbox.update(1 / 60, 1.6);
        activeTime += 1000 / 60;
      }
      camera.lookAt(ball.position);
      camera.updateMatrixWorld(true);
      assert.equal(sandbox.grab(false), true);
    }
    assert.deepEqual(drill.state(), {phase:'completed',catches:3});
    assert.ok(drill.record().bestMs > 0);
    assert.equal(createLocalAchievements({storage}).snapshot().achievements[0].id, 'clean-wall-rally');
    drill.start();
    camera.lookAt(0, 1.6, -2.2);
    camera.updateMatrixWorld(true);
    assert.equal(sandbox.charge(0), true);
    sandbox.throw(800);
    for (let i = 0; i < 80 && status.at(-1).streak < 4; i++) sandbox.update(1 / 60, 1.6);
    assert.deepEqual(status.at(-1), {streak: 4, phase: 'returned'});
    let bounced = false;
    for (let i = 0; i < 100; i++) {
      const before = ball.position.y;
      sandbox.update(1 / 60, 1.6);
      if (before < .075 && ball.position.y > before + .005) { bounced = true; break; }
    }
    assert.equal(bounced,true,'dirty return bounces on the actual Rapier floor');
    camera.position.set(ball.position.x, 1.3, ball.position.z + .6);
    camera.lookAt(ball.position);
    camera.updateMatrixWorld(true);
    assert.equal(sandbox.grab(false),true);
    assert.deepEqual(status.at(-1), {streak: 4, phase: 'ready'});
    assert.equal(drill.state().catches,0,'the floor bounce breaks only the clean-catch challenge');
    camera.position.set(0, 1.6, 0);
    assert.equal(sandbox.equip('tennis'), true);
    assert.deepEqual(status.at(-1), {streak: 0, phase: 'ready'});
    assert.equal(drill.state().catches,0);
    assert.equal(sandbox.stats().temporary, 1);
    camera.lookAt(0, 0, -1);
    camera.updateMatrixWorld(true);
    assert.equal(sandbox.charge(0), true);
    sandbox.throw(800);
    for (let i = 0; i < 80 && status.at(-1).phase !== 'miss'; i++) sandbox.update(1 / 60, 1.6);
    assert.deepEqual(status.at(-1), {streak: 0, phase: 'miss'});
  } finally {
    sandbox.dispose();
    material.dispose();
    floor.geometry.dispose();
    wall.geometry.dispose();
  }
});

test('a hand may anticipate a return but never collect on launch, after a pause or on the next throw', () => {
  const tennis = createWallTennis();
  tennis.select();
  assert.equal(tennis.reach(),false);
  tennis.launch();
  assert.equal(tennis.reach(),true);
  assert.equal(tennis.readyToCatch(),false);
  tennis.tick(.16);
  tennis.impact('wall');
  assert.equal(tennis.readyToCatch(),true);
  tennis.tick(.34);
  assert.equal(tennis.readyToCatch(),false);
  tennis.reach();
  tennis.cancelReach();
  assert.equal(tennis.readyToCatch(),false);
  tennis.reach();
  tennis.retrieve();
  tennis.launch();
  tennis.impact('wall');
  assert.equal(tennis.readyToCatch(),false);
});

test('a physical return is caught off the crosshair only with input, sight and reach', async () => {
  await preparePhysics();
  for (const mode of ['catch','no click','blocked','look away']) {
    const scene = new Scene();
    const wall = new Mesh(new BoxGeometry(8,5,.12),new MeshBasicMaterial());
    wall.position.set(0,1.6,-2.2);
    scene.add(wall);
    scene.updateMatrixWorld(true);
    const camera = new PerspectiveCamera();
    camera.position.y = 1.62;
    const events = [];
    let returning = false;
    const sandbox = createSchoolPhysics({scene, meshes:[wall], doors:new Map(), camera,
      hit: () => mode === 'blocked' && returning ? {object:wall,distance:.15} : null,
      onTennis: s => { if(s.phase==='returned') returning=true; },
      onTennisVolley: e => events.push(e)});
    try {
      sandbox.equip('tennis');
      sandbox.charge(0);
      sandbox.throw(800);
      for(let i=0; i<65 && !returning; i++) sandbox.update(1/60,1.62);
      assert.equal(returning,true);
      if(mode==='look away') camera.rotation.y = Math.PI;
      if(mode!=='no click') assert.ok(sandbox.reachForBall());
      for(let i=0; i<36; i++) sandbox.update(1/60,1.62);
      assert.equal(sandbox.heldInfo()?.name === 'tennis', mode==='catch', mode);
      assert.equal(events.filter(e=>e==='clean').length,mode==='catch'?1:0);
    } finally {
      sandbox.dispose();
      wall.geometry.dispose();
      wall.material.dispose();
    }
  }
});
