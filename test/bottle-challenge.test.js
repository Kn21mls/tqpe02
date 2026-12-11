import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene} from 'three';
import {createBottleChallenge, bottlePracticeEnabled} from '../bottle-challenge.js';
import {createSchoolPhysics, preparePhysics} from '../school-physics.js';

function offer(challenge, landed) {
  challenge.observe('flight');
  assert.equal(challenge.observe(landed ? 'landed' : 'missed'), true);
}

test('the playtest route is default off and requires the explicit opt-in value', () => {
  assert.equal(bottlePracticeEnabled(''),false);
  assert.equal(bottlePracticeEnabled('?bottleChallenge=0'),false);
  assert.equal(bottlePracticeEnabled('?bottleChallenge=true'),false);
  assert.equal(bottlePracticeEnabled('?bottleChallenge=1'),true);
});

test('an opt-in bottle practice counts three nonconsecutive landings in five throws', () => {
  const drill = createBottleChallenge();
  assert.equal(drill.observe('flight'), false);
  drill.start();
  assert.equal(drill.observe('landed'), false, 'pre-existing flight cannot count');
  for (const scored of [false,true,false,true,true]) offer(drill,scored);
  assert.deepEqual(drill.state(), {phase:'completed', landed:3, used:5, inFlight:false});
  assert.equal(drill.observe('flight'), false);
  drill.cancel();
  assert.deepEqual(drill.state(), {phase:'idle', landed:0, used:0, inFlight:false});
});

test('duplicate settlements and interrupted/replaced throws cannot refill the five tries', () => {
  const drill = createBottleChallenge();
  drill.start();
  drill.observe('flight');
  assert.equal(drill.observe('missed'), true);
  assert.equal(drill.observe('landed'), false);
  drill.observe('flight');
  drill.observe('flight');
  assert.deepEqual(drill.state(), {phase:'running', landed:0, used:2, inFlight:true});
  for (let i = 0; i < 3; i++) drill.observe('flight');
  assert.deepEqual(drill.state(), {phase:'failed', landed:0, used:5, inFlight:false});
  assert.equal(drill.observe('landed'), false);
  drill.start();
  drill.observe('flight');
  drill.start();
  assert.equal(drill.observe('landed'), false, 'restart cancels only drill credits, not live physics');
  assert.deepEqual(drill.state(), {phase:'running', landed:0, used:0, inFlight:false});
});

test('three real Rapier landings complete voluntarily while preserving the ordinary Bottle Flip streak', async () => {
  await preparePhysics();
  const scene = new Scene(), camera = new PerspectiveCamera(), ray = new Raycaster();
  const floor = new Mesh(new BoxGeometry(18,.2,18), new MeshBasicMaterial());
  floor.position.y = -.1;
  scene.add(floor);
  scene.updateMatrixWorld(true);
  const meshes = [floor], drill = createBottleChallenge();
  const grow = [];
  let outcome;
  camera.position.set(0,1.62,0);
  const sandbox = createSchoolPhysics({scene, meshes, doors:new Map(), camera,
    hit(position,direction,distance) {
      ray.set(position,direction);
      ray.far = distance;
      return ray.intersectObjects(meshes,false)[0];
    },
    onBottleFlip(value) { outcome=value; grow.push(value); drill.observe(value.outcome); },
  });
  try {
    drill.start();
    for (const [n,[x,z]] of [[0,-1],[1,0],[-1,0]].entries()) {
      camera.lookAt(x,1.62,z);
      camera.updateMatrixWorld(true);
      assert.equal(sandbox.equip('bottle'),true);
      const old=outcome;
      assert.equal(sandbox.charge(0),true);
      sandbox.throw(240);
      for (let i=0;i<390;i++) {
        sandbox.update(1/60,1.62);
        if (outcome!==old && ['landed','missed'].includes(outcome?.outcome)) break;
      }
      assert.deepEqual(outcome,{streak:n+1,best:n+1,outcome:'landed'});
    }
    assert.deepEqual(drill.state(), {phase:'completed', landed:3, used:3, inFlight:false});
    assert.deepEqual(grow.map(e=>e.outcome),['flight','landed','flight','landed','flight','landed']);
  } finally {
    sandbox.dispose();
    floor.geometry.dispose();
    floor.material.dispose();
  }
});
