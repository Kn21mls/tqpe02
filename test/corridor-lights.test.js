import assert from 'node:assert/strict';
import test from 'node:test';
import {PerspectiveCamera, Scene, Vector3, Vector4} from 'three';
import {createSoloSession, directorMode} from '../solo.js';
import {corridorFixtureMaterial, corridorShade, createCorridorLightCue} from '../corridor-lights.js';

function setup(segmentClear) {
  const out = {value: Array.from({length: 3}, () => new Vector4(0, 0, 0, 0))};
  const camera = new PerspectiveCamera();
  function move(x, y = 1.6, z = 0, dir = 1) {
    camera.position.set(x, y, z);
    camera.lookAt(x + dir, y, z);
    camera.updateMatrixWorld(true);
  }
  move(0);
  const cue = createCorridorLightCue(p => p.x > 6 ? null : new Vector3(p.x, p.y+1.35, p.z), out, undefined, segmentClear);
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
