import assert from 'node:assert/strict';
import test from 'node:test';
import {PerspectiveCamera, Scene, Vector3, Vector4} from 'three';
import {createSoloSession, directorMode} from '../solo.js';
import {corridorFixtureMaterial, corridorShade, createCorridorLightCue} from '../corridor-lights.js';

function setup(segmentClear, onLampLoss, onLampRestore) {
  const out = {value: Array.from({length: 3}, () => new Vector4(0, 0, 0, 0))};
  const camera = new PerspectiveCamera();
  function move(x, y = 1.6, z = 0, dir = 1) {
    camera.position.set(x, y, z);
    camera.lookAt(x + dir, y, z);
    camera.updateMatrixWorld(true);
  }
  move(0);
  const cue = createCorridorLightCue(p => p.x > 6 ? null : new Vector3(p.x, p.y+1.35, p.z), out, undefined, segmentClear, onLampLoss, onLampRestore);
  function walk(y, z = 0) {
    for (const x of [0, 2.3, 4.6, 6.9]) {
      move(x, y, z);
      cue.update(.5, camera, true, false);
    }
  }
  return {cue, camera, out, move, walk};
}

test('only passed fixtures can fade in nearest-to-farthest order, then restore', () => {
  const {cue, camera, out, move, walk} = setup();
  walk();
  move(7);
  assert.equal(cue.tryCue(camera), true);
  assert.deepEqual(out.value.map(p => p.x), [4.6, 2.3, 0]);
  cue.update(.50, camera, false, false);
  assert.ok(out.value[0].w > 0);
  assert.equal(out.value[1].w, 0);
  cue.update(.65, camera, false, false);
  assert.ok(out.value[1].w > out.value[2].w);
  assert.equal(cue.tryCue(camera), false);
  cue.update(9, camera, false, false);
  assert.ok(out.value.every(p => p.w === 0));
  assert.equal(cue.tryCue(camera), false);
});

test('refuse other side, level, turned route, busy cancellation and unlit path', () => {
  const {cue, camera, out, move, walk} = setup();
  walk();
  move(7, 1.6, 0, -1);
  assert.equal(cue.tryCue(camera), false);
  move(7, 4.6);
  assert.equal(cue.tryCue(camera), false);
  move(7, 1.6, 1.4);
  assert.equal(cue.tryCue(camera), false);
  move(7);
  assert.equal(cue.tryCue(camera), true);
  cue.update(1, camera, false, false);
  assert.equal(cue.update(.1, camera, false, true), true);
  assert.ok(out.value.every(p => p.w === 0));
  assert.equal(cue.tryCue(camera), false);
  cue.update(100, camera, false, false);
  assert.equal(cue.tryCue(camera), false);
});

test('a door closed after walking stops the cue at the first obstructed fixture', () => {
  let door = null;
  const {cue, camera, out, move, walk} = setup((point, fixture) =>
    door == null || !(fixture.x < door && door < point.x));
  walk();
  move(7);
  door = 3.5; // Only one of the previously passed lamps is reachable now.
  assert.equal(cue.tryCue(camera), false);
  assert.ok(out.value.every(p => p.w === 0));
  door = 1; // Two lamps are reachable. The third must not be cued.
  assert.equal(cue.tryCue(camera), true);
  cue.update(2, camera, false, false);
  assert.deepEqual(out.value.map(p => p.x), [4.6, 2.3, 0]);
  assert.deepEqual(out.value.map(p => p.w), [1, 1, 0]);
});

test('closing a door during an active cue restores lit panels and cancels pending panels', () => {
  let door = null, checks = 0;
  const {cue, camera, out, move, walk} = setup((point, fixture) => {
    checks++;
    return door == null || !(fixture.x < door && door < point.x);
  });
  walk();
  move(7);
  assert.equal(cue.tryCue(camera), true);
  cue.update(.45, camera, false, false);
  assert.ok(out.value[0].w > 0);
  assert.equal(out.value[1].w, 0);
  const before = checks;
  door = 3;
  cue.update(.1, camera, false, false);
  assert.equal(checks, before); // Cap visibility checks during active frames.
  assert.equal(cue.update(.15, camera, false, false), true);
  assert.ok(checks > before);
  assert.ok(out.value.every(p => p.w === 0));
  cue.update(1, camera, false, false);
  assert.ok(out.value.every(p => p.w === 0));
  assert.equal(cue.tryCue(camera), false);
});

test('filter authored panel materials and only modify assigned light contributions', () => {
  assert.ok(corridorFixtureMaterial('kz_led_panel_600_off'));
  assert.ok(corridorFixtureMaterial('Panel diffuser'));
  // The wings rebuilt in v108 have panels of their own.
  for (const name of ['NIS2  |  lampglass', 'NIS2  |  lamp', 'A • Линейная лампа', 'V104 • Лампа холл выкл']) assert.ok(corridorFixtureMaterial(name), name);
  assert.equal(corridorFixtureMaterial('led_rim'), false);
  assert.equal(corridorFixtureMaterial('drop_light'), false);
  const shader = () => ({uniforms: {}, fragmentShader: '#include <emissivemap_fragment>\n#include <aomap_fragment>'});
  const fixture = shader();
  corridorShade(fixture, 'fixtureWorld', true);
  assert.match(fixture.fragmentShader, /totalEmissiveRadiance \*= 1\. - corridorDim\(fixtureWorld\)/);
  assert.doesNotMatch(fixture.fragmentShader, /indirectDiffuse/);
  const floor = shader();
  corridorShade(floor, 'surfaceWorld');
  const idleGuard = /if \(corridorFade\[0\]\.w \+ corridorFade\[1\]\.w \+ corridorFade\[2\]\.w > 0\.\)/;
  assert.match(fixture.fragmentShader, idleGuard);
  assert.match(floor.fragmentShader, idleGuard);
  assert.equal((floor.fragmentShader.match(/corridorDim\(surfaceWorld\)/g) ?? []).length, 1);
  assert.match(floor.fragmentShader, /indirectDiffuse \*= 1\. - \.72 \* corridorDarkening/);
  assert.match(floor.fragmentShader, /indirectSpecular \*= 1\. - \.65 \* corridorDarkening/);
});

test('corridor cues never tick in multiplayer, lobby, Hunt or walkthrough modes', () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const create = options => createSoloSession({
    scene, hit: () => null, observer: false, directed: directorMode(options),
    corridorCue: {update: () => { throw new Error('called in wrong mode'); }}
  });
  assert.equal(directorMode({mode:'solo'}),true);
  for (const options of [{}, {mode:'hunt'}, {mode:'solo',lan:true}, {networkMode:'free'}, {schoolLobby:true}]) {
    assert.equal(directorMode(options),false);
    const session = create(options);
    session.update(.25,camera,1.62);
    session.dispose();
  }
});

test('fading real nearby fixtures gently modulates the ambient lamp signal and restores it', () => {
  const reports = [];
  const {cue, camera, out, move, walk} = setup(undefined, loss => reports.push(loss));
  walk();
  move(7);
  assert.deepEqual(reports, [], 'a normal walk never changes ballast audio');
  assert.equal(cue.tryCue(camera), true);
  cue.update(.2, camera, false, false);
  const first = reports.at(-1);
  assert.ok(first > 0 && first < 1);
  cue.update(.65, camera, false, false);
  const peak = reports.at(-1);
  assert.ok(peak > first && peak < 1 && Math.round(peak * 16) === peak * 16);
  const sampleCount = reports.length;
  cue.update(.001, camera, false, false);
  assert.equal(reports.length, sampleCount, 'stable fade bands do not reschedule WebAudio each frame');
  move(12); // still within the corridor event envelope, but farther from every affected lamp
  cue.update(.25, camera, false, false);
  assert.ok(reports.at(-1) < peak);
  assert.ok(out.value.some(p => p.w > 0));
  cue.update(9, camera, false, false);
  assert.equal(reports.at(-1), 0, 'natural expiry restores the full hum');
  walk();
  move(7);
  assert.equal(cue.tryCue(camera), true);
  cue.update(1, camera, false, false);
  assert.ok(reports.at(-1) > 0);
  cue.reset();
  assert.equal(reports.at(-1), 0, 'pause and dispose use the same cleanup');
});

test('occlusion from the current listener restores the hum without sharing across rooms', () => {
  let wall = false;
  const reports = [];
  const {cue, camera, out, move, walk} = setup(point => !wall || point.z === 0, loss => reports.push(loss));
  walk();
  move(7);
  assert.equal(cue.tryCue(camera), true);
  cue.update(1, camera, false, false);
  assert.ok(reports.at(-1) > 0);
  wall = true;
  move(7, 1.6, 1.4);
  cue.update(.25, camera, false, false);
  assert.equal(reports.at(-1), 0);
  assert.ok(out.value.some(slot => slot.w > 0), 'the original corridor still has the visual cue');
});

test('starter belongs to the visible fixture restoration, not distance or cue teardown', () => {
  const restored = [];
  const {cue,camera,out,move,walk} = setup(undefined,()=>{}, point => restored.push(point.x));
  walk(); move(7); assert.equal(cue.tryCue(camera),true);
  cue.update(2,camera,false,false);
  move(11.5); cue.update(.25,camera,false,false);
  assert.equal(out.value[0].w,1,'the fixture is still dark when the listener walks away');
  assert.deepEqual(restored,[]);
  cue.reset(); assert.deepEqual(restored,[],'cleanup does not play a starter');
  walk(); move(7); assert.equal(cue.tryCue(camera),true);
  cue.update(4.51,camera,false,false);
  assert.deepEqual(restored,[4.6]);
  cue.update(.1,camera,false,false);
  assert.deepEqual(restored,[4.6],'one event per fixture');
});

test('a closed corridor door cannot reveal a fixture by playing its starter', () => {
  let blocked=false;
  const heard=[];
  const {cue,camera,move,walk} = setup(()=>!blocked,()=>{},p=>heard.push(p.x));
  walk();move(7);assert.equal(cue.tryCue(camera),true);
  cue.update(4.32,camera,false,false);
  blocked=true;cue.update(.40,camera,false,false);
  assert.deepEqual(heard,[]);
});
