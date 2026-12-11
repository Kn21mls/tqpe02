import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene, Vector3} from 'three';
import {binPrecisionEnabled, createBinPrecisionRecord, createBinPrecisionShot, crossedBin} from '../bin-precision.js';
import {createLocalAchievements, nextBinPrecisionTarget} from '../local-achievements.js';
import {createSchoolPhysics, preparePhysics} from '../school-physics.js';

test('only a descending crossing through the mouth is a precision toss', () => {
  const bin = {x:1,y:2,z:3}, at = (x,y,z=3) => ({x,y,z});
  assert.equal(crossedBin(at(.95,2.49),at(1.16,2.40),bin),true);
  assert.equal(crossedBin(at(1.19,2.48),at(1,2.38),bin),false);
  assert.equal(crossedBin(at(1,2.40),at(1,2.49),bin),false);
  assert.equal(crossedBin(at(1,2.40),at(1,2.37),bin),false);
});

test('only a live paper throw from the same floor can score, once, without earlier contact', () => {
  const bin = {x:0,y:0,z:0}, before={x:0,y:.7,z:0}, after={x:0,y:.4,z:0};
  const paper = {name:'paper'}, tennis = {name:'tennis'}, shot = createBinPrecisionShot(bin);
  const hit = (item, touched = false) => shot.step(item,before,after,1/60,touched);
  assert.equal(hit(paper),null);
  for (const [item, feet] of [[tennis,{x:0,y:0,z:2}],[paper,{x:0,y:1,z:2}],[paper,{x:0,y:0,z:.7}]]) {
    shot.launch(item,feet);
    assert.equal(hit(item),null);
  }
  const feet = {x:0,y:.02,z:2.6};
  shot.launch(paper,feet);
  assert.equal(hit(paper,true),null);
  assert.equal(hit(paper),null);
  shot.launch(paper,feet);
  shot.clear(paper);
  assert.equal(hit(paper),null);
  shot.launch(paper,feet);
  assert.equal(shot.step(paper,before,after,3.1,false),null);
  shot.launch(paper,feet);
  assert.equal(hit(paper),2.6);
  assert.equal(hit(paper),null);
});

test('personal best is opt-in, local, per map, and a second tab cannot downgrade it', () => {
  const items = new Map(), storage = () => ({getItem:k=>items.get(k),setItem:(k,v)=>items.set(k,v)});
  const first = createBinPrecisionRecord('schoolA', storage), stale = createBinPrecisionRecord('schoolA', storage);
  assert.equal(binPrecisionEnabled(''),false);
  assert.equal(binPrecisionEnabled('?binPrecision=1'),true);
  assert.equal(first.note(.98),false);
  assert.equal(first.note(2.854),true);
  assert.equal(stale.note(1.92),true);
  assert.deepEqual(stale.state(),{last:192,best:285});
  assert.equal(createBinPrecisionRecord('schoolA', storage).state().best,285);
  assert.equal(createBinPrecisionRecord('schoolB', storage).state().best,0);
});

test('regular Free Play Rapier tosses award two device tiers from the existing bin', async () => {
  await preparePhysics();
  const scene = new Scene(), camera = new PerspectiveCamera(), ray = new Raycaster();
  const floor = new Mesh(new BoxGeometry(20,.2,20),new MeshBasicMaterial());
  floor.position.y = -.1;
  scene.add(floor);
  camera.position.set(0,1.62,0);
  camera.lookAt(0,1.62,-1);
  camera.updateMatrixWorld(true);
  scene.updateMatrixWorld(true);
  const meshes = [floor], events = [], ordinaryScores = [];
  const saved = new Map();
  const storage = () => ({getItem:key=>saved.get(key),setItem:(key,value)=>saved.set(key,value)});
  const progress = createLocalAchievements({storage,clock:()=>1000});
  const sandbox = createSchoolPhysics({
    scene, meshes, camera, doors:new Map(),
    hit(from,direction,distance) {
      ray.set(from,direction); ray.far=distance; return ray.intersectObjects(meshes,false)[0];
    },
    onBin:score=>ordinaryScores.push(score), onBinPrecision(distance) {
      events.push(distance);
      progress.observeBinPrecision(distance);
    },
  });
  const step = count => { for (let i=0; i<count; i++) sandbox.update(1/60,1.62); };
  try {
    assert.equal(sandbox.hasBin,true);
    const shell = scene.children.find(node => node.geometry?.type === 'CylinderGeometry' && node.geometry.parameters.openEnded);
    assert.ok(shell,'existing waste bin');
    const center = shell.position.clone();
    // Each throw needs a different aim and charge. Do not inject
    // body state or velocity: use the exact equip/charge/release path from UI.
    const shot = (distance, targetHeight, charge) => {
      camera.position.copy(center).add(new Vector3(0,1.39,distance));
      camera.lookAt(center.clone().add(new Vector3(-.16,targetHeight,0)));
      camera.updateMatrixWorld(true);
      assert.equal(sandbox.equip('paper'),true);
      assert.equal(sandbox.charge(0),true);
      sandbox.throw(charge);
      step(180);
    };
    assert.equal(nextBinPrecisionTarget(progress.snapshot()),2);
    shot(2,.78,600);
    assert.deepEqual(events,[2]);
    assert.deepEqual(ordinaryScores,[1]);
    assert.equal(nextBinPrecisionTarget(progress.snapshot()),2.5);
    shot(2.5,.96,800);
    assert.deepEqual(events,[2,2.5]);
    assert.deepEqual(ordinaryScores,[1,2]);
    const retained = createLocalAchievements({storage}).snapshot();
    assert.equal(retained.xp,25);
    assert.equal(retained.featuredTitle.id,'paper-sharpshooter');
    assert.equal(nextBinPrecisionTarget(retained),null);
  } finally {
    sandbox.dispose(); floor.geometry.dispose(); floor.material.dispose();
  }
});
