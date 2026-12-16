import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {BoxGeometry, Mesh, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Raycaster, Scene, Vector3} from 'three';
import {visualResidency, validateGeometryIndex} from '../geometry-stream.js';

const map = {geometry:{sha256:'a'.repeat(64), bytes:2_000_000},version:'b'.repeat(64)};
const manifest = {core:{sha256:'c'.repeat(64)}};
const asset = (type, letter) => ({
  url:'maps/stream-'+'a'.repeat(16)+'/geo-'+type+'-'+letter.repeat(24)+'.glb',
  bytes:25, sha256:letter.repeat(64),
});
test('only a previously bound Solo pilot forces a clean hash switch to Hunt', async () => {
  const app = await readFile(new URL('../app.js', import.meta.url), 'utf8');
  const route = app.match(/function route\(\) \{[\s\S]*?\n\}/)[0];
  for (const [previous,bound,hash,expected] of [
    ['solo',true,'#hunt','reload'], ['solo',false,'#hunt','hunt'],
    ['play',true,'#hunt','reload'], ['play',false,'#hunt','hunt'],
    ['solo',true,'#solo','solo'], ['hunt',false,'#solo','solo'],
  ]) {
    const actions = [];
    vm.runInNewContext(route + '\nroute();', {
      location:{hash,reload:()=>actions.push('reload')}, area:previous, localOnly:true, rc07:true,
      tour:{usesSoloGeometry:()=>bound}, $:()=>({hidden:previous === 'play'}),
      stopTour(){}, closeRoom(){}, applyLanguage(){}, openTour:(_,mode)=>actions.push(mode),
    });
    assert.deepEqual(actions,[expected]);
  }
});
function fixture() {
  const core = asset('core','d');
  core.parts = [{url:core.url+'.part0',bytes:core.bytes,sha256:core.sha256}];
  return {schemaVersion:2,geometrySha256:map.geometry.sha256,mapVersion:map.version,
    parentCoreSha256:manifest.core.sha256,core,proxy:asset('proxy','e'),
    zones:[{id:'sign',...asset('zone','f'),targets:[{mesh:4,primitive:2,material:5}],
      bounds:[0,0,0,1,2,1],residentBytes:400_000}]};
}
test('crossed releases, off-origin URLs, conflicting slots, duplicates and over-budget payloads fail before decoding', () => {
  const good = fixture();
  assert.equal(validateGeometryIndex(good,map,manifest),good);
  for (const change of [
    m => m.mapVersion = 'c'.repeat(64), m => m.geometrySha256 = m.mapVersion,
    m => m.core.parts[0].bytes++, m => m.parentCoreSha256 = m.core.sha256,
    m => m.proxy.url = 'https://example.org/x.glb', m => m.zones[0].url = '../door.glb',
    m => m.zones.push({...m.zones[0],...asset('zone','0'), id:'sign'}),
    m => m.zones[0].targets.push(m.zones[0].targets[0]), m => m.zones[0].residentBytes = 3_600_001,
    m => m.zones.push({...m.zones[0],...asset('zone','0'),id:'other',targets:[{mesh:4,primitive:2,material:8}]}),
    m => m.zones[0].bounds[2] = 2, m => m.zones[0].bounds[4] = NaN,
  ]) {
    const bad = fixture();
    change(bad);
    assert.throws(() => validateGeometryIndex(bad,map,manifest), /manifest/);
  }
});

const near = {x:4,y:0,z:0}, far = {x:20,y:0,z:0}, idle = {x:0,y:0};
function rig(load, suppliedZones = fixture().zones, budget = {}) {
  const scene = new Scene(), source = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
  source.geometry.deleteAttribute('uv'); // no texture receivers in this pilot
  source.geometry.translate(.5,1,.5);
  source.geometry.boundsTree = {}; // check that production binding only takes sealed sources
  source.matrixAutoUpdate = false;
  scene.add(source);
  scene.updateMatrixWorld(true);
  const gltf = {scene,parser:{associations:new Map([
    [source,{meshes:4,primitives:2}], [source.material,{materials:5}],
  ])}};
  const marks = [];
  const proxies = suppliedZones.map(() => new PlaneGeometry());
  const pilot = visualResidency(suppliedZones,proxies,
    {load,invalidate:()=>{},mark:(event,id) => marks.push([event,id]),...budget});
  pilot.bind(gltf);
  pilot.start();
  return {scene,source,pilot,marks,proxies};
}
test('native visual detail follows projected motion, not collision or interactable state', async () => {
  const native = new BoxGeometry(2,3,4);
  let freed = 0;
  native.addEventListener('dispose', () => freed++);
  const {scene,source,pilot,marks,proxies} = rig(async () => [native]);
  const display = scene.children[1], collision = source.geometry;
  assert.equal(source.visible,false);
  assert.equal(display.geometry,proxies[0]);
  assert.equal(display.material,source.material);
  assert.deepEqual(source.matrixWorld,display.matrixWorld);
  const ray = new Raycaster(new Vector3(0.5,1,5),new Vector3(0,0,-1));
  const first = ray.intersectObjects([source],false)[0];
  assert.equal(first.distance,4);
  const ahead = {x:11,y:0,z:0};
  assert.equal(pilot.tick(0,ahead,idle,true),undefined);
  const work = pilot.tick(100,ahead,{x:-3,y:0},true);
  assert.equal(pilot.tick(110,ahead,{x:-3,y:0},true),undefined,'one pending decode');
  await work;
  assert.equal(display.geometry,native);
  assert.equal(source.geometry,collision);
  assert.equal(ray.intersectObjects([source],false)[0].distance,first.distance);
  pilot.tick(200,far,idle,true);
  pilot.tick(2100,far,idle,true);
  assert.equal(freed,0);
  pilot.tick(2101,near,idle,true);
  pilot.tick(2200,far,idle,true);
  pilot.tick(4400,far,idle,true);
  assert.equal(display.geometry,proxies[0]);
  assert.equal(freed,1);
  assert.deepEqual(marks.map(m => m[0]),['proxy','attach','evict']);
  pilot.dispose();
  assert.equal(source.visible,true);
  assert.deepEqual(scene.children,[source]);
});

test('failed detail stays on proxy, retries after delay and never affects a different level', async t => {
  t.mock.method(console,'warn',()=>{});
  let calls = 0;
  const {pilot,proxies,scene} = rig(async () => {
    if (++calls === 1) throw Error('bad SHA');
    return [new BoxGeometry()];
  });
  await pilot.tick(0,{x:0,y:20,z:0},idle,true);
  assert.equal(calls,0);
  await pilot.tick(0,near,idle,true);
  await pilot.tick(11999,near,idle,true);
  assert.equal(calls,1);
  assert.equal(scene.children[1].geometry,proxies[0]);
  await pilot.tick(12000,near,idle,true);
  assert.equal(calls,2);
  assert.notEqual(scene.children[1].geometry,proxies[0]);
  pilot.stop();
  assert.equal(scene.children[1].geometry,proxies[0]);
  pilot.dispose();
});

test('exhausted detail waits for a sustained departure and re-entry, not radius jitter', async () => {
  let calls = 0;
  const {pilot,proxies,scene} = rig(async () => {
    if (++calls <= 2) throw Error('bad SHA');
    return [new BoxGeometry()];
  },undefined,{onError(){}});
  await pilot.tick(0,near,idle,true);
  await pilot.tick(12000,near,idle,true);
  await pilot.tick(48000,near,idle,true);
  await pilot.tick(50000,far,idle,true);
  await pilot.tick(52199,far,idle,true);
  await pilot.tick(52200,near,idle,true);
  assert.equal(calls,2);
  assert.equal(scene.children[1].geometry,proxies[0]);
  await pilot.tick(53000,far,idle,true);
  await pilot.tick(55200,far,idle,true);
  assert.equal(calls,2,'do not request the distant sector');
  await pilot.tick(55201,near,idle,true);
  assert.equal(calls,3);
  assert.notEqual(scene.children[1].geometry,proxies[0]);
  pilot.dispose();
});

test('online re-arms failed detail on an eligible tick only, and only during a live session', async () => {
  let calls = 0;
  const listeners = new Set();
  const network = {
    addEventListener(name,fn){ assert.equal(name,'online'); listeners.add(fn); },
    removeEventListener(name,fn){ assert.equal(name,'online'); listeners.delete(fn); },
  };
  const {pilot} = rig(async () => {
    if (++calls <= 2) throw Error('offline');
    return [new BoxGeometry()];
  },undefined,{network,onError(){}});
  await pilot.tick(0,near,idle,true);
  await pilot.tick(12000,near,idle,true);
  assert.equal(listeners.size,1);
  for (const fn of listeners) fn();
  await pilot.tick(12001,near,idle,false);
  assert.equal(calls,2);
  await pilot.tick(12002,near,idle,true);
  assert.equal(calls,3);
  assert.equal(pilot.stats().residentCount,1);
  pilot.stop();
  assert.equal(listeners.size,0);
  pilot.start();
  assert.equal(listeners.size,1);
  pilot.dispose();
  assert.equal(listeners.size,0);
});

function viewRig() {
  const [zone] = fixture().zones;
  const camera = new PerspectiveCamera(70,1,.1,100);
  camera.position.set(0,1,0);
  camera.updateMatrixWorld();
  const calls = [];
  const zones = [ ['reserve',3], ['behind',6], ['ahead',-4] ].map(([id,z]) =>
    ({...zone,id,bounds:[-.5,0,z,.5,2,z+1]}));
  const {pilot} = rig(async ({id}) => {
    calls.push(id);
    return [new BoxGeometry()];
  },zones,{camera});
  return {pilot,camera,calls};
}

test('stationary pilot prefers visible detail, keeps a near reserve and follows a turn', async () => {
  const {pilot,camera,calls} = viewRig();
  for (const t of [0,50,100]) await pilot.tick(t,camera.position,idle,true);
  assert.deepEqual(calls,['ahead','reserve']);
  camera.rotation.y = Math.PI;
  camera.updateMatrixWorld();
  await pilot.tick(150,camera.position,idle,true);
  assert.deepEqual(calls,['ahead','reserve','behind']);
  pilot.dispose();
});

test('walking backwards still prefetches approaching detail outside the frustum', async () => {
  const {pilot,camera,calls} = viewRig();
  await pilot.tick(0,camera.position,idle,true);
  await pilot.tick(50,camera.position,idle,true);
  await pilot.tick(100,camera.position,{x:0,z:3},true);
  assert.ok(calls.includes('behind'));
  pilot.dispose();
});

test('defer on slow frames without starving native detail on a weak machine', async () => {
  let calls = 0;
  const {pilot} = rig(async () => { calls++; return [new BoxGeometry()]; });
  const approaching = {x:7,y:0,z:0};
  await pilot.tick(100,approaching,idle,true,95);
  await pilot.tick(300,approaching,idle,true,95);
  assert.equal(calls,0);
  await pilot.tick(600,approaching,idle,true,95);
  assert.equal(calls,1);
  pilot.dispose();
});

test('leaving, pausing or crossing the far radius invalidates even non-cancellable decode', async () => {
  for (const cancel of ['distance','pause','leave']) {
    let finish, signal;
    const {pilot,marks,scene,proxies} = rig((_,s) => {
      signal=s;
      return new Promise(resolve => finish=resolve);
    });
    const pending = pilot.tick(0,near,idle,true);
    if (cancel === 'distance') pilot.tick(1,far,idle,true);
    if (cancel === 'pause') pilot.suspend();
    if (cancel === 'leave') { pilot.stop(); pilot.start(); }
    assert.ok(signal.aborted);
    let releases = 0;
    const late = new BoxGeometry();
    late.addEventListener('dispose',()=>releases++);
    finish([late]);
    await pending;
    assert.equal(releases,1);
    assert.equal(scene.children[1].geometry,proxies[0]);
    assert.equal(marks.length,1);
    pilot.dispose();
  }
});

test('different visual groups may share one collision source without double release of material', async () => {
  const [first] = fixture().zones;
  const other = {...first,id:'leaves',bounds:[19,0,0,21,2,1]};
  const {scene,pilot,source,proxies} = rig(async () => [new BoxGeometry()], [first,other]);
  let materialReleased = 0;
  source.material.addEventListener('dispose',()=>materialReleased++);
  await pilot.tick(0,near,idle,true);
  await pilot.tick(20,far,idle,true);
  pilot.tick(2220,far,idle,true);
  assert.equal(scene.children[1].geometry,proxies[0]);
  assert.notEqual(scene.children[2].geometry,proxies[1]);
  pilot.dispose();
  pilot.dispose();
  assert.deepEqual(scene.children,[source]);
  assert.equal(materialReleased,0);
});

test('eviction respects bytes, count and proximity; CPU collision is independent', async () => {
  const [first] = fixture().zones;
  const second = {...first,id:'second',bounds:[6,0,0,7,2,1],residentBytes:840};
  first.residentBytes = 840;
  const {pilot,scene,source,proxies} = rig(async () => [new BoxGeometry()], [first,second], {memoryBytes:900,maxSectors:1});
  const before = source.geometry;
  await pilot.tick(0,{x:.5,y:1,z:.5},idle,true);
  await pilot.tick(50,{x:3.5,y:1,z:.5},idle,true);
  assert.deepEqual(pilot.stats().native,['sign'], 'do not evict a similarly near sector');
  await pilot.tick(100,{x:6.5,y:1,z:.5},idle,true);
  assert.deepEqual(pilot.stats().native,['second']);
  assert.equal(pilot.stats().residentCount,1);
  assert.ok(pilot.stats().residentBytes > 0 && pilot.stats().residentBytes < 900);
  assert.equal(scene.children[1].geometry,proxies[0]);
  assert.equal(source.geometry,before);
  pilot.stop();
  assert.equal(pilot.stats().residentBytes,0);
  pilot.dispose();
});

test('a decoded package over its declared memory budget stays on proxy and releases allocated buffers', async () => {
  const [first] = fixture().zones;
  first.residentBytes = 80;
  const detail = new BoxGeometry();
  let freed = 0;
  detail.addEventListener('dispose',()=>freed++);
  let errors = 0;
  const {pilot,scene,proxies} = rig(async () => [detail],[first],{onError:()=>errors++});
  await pilot.tick(0,near,idle,true);
  assert.equal(errors,1);
  assert.equal(freed,1);
  assert.equal(pilot.stats().residentBytes,0);
  assert.equal(scene.children[1].geometry,proxies[0]);
  pilot.dispose();
});
