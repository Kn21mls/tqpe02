import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {MeshStandardMaterial, ShaderLib, Vector3} from 'three';
import {createAfterHours, eveningZone, takeLight} from '../after-hours.js';
import {lampOut, buildEveningField, eveningReceiver} from '../after-hours-field.js';
import {createEveningSky, horizonLight, openAir} from '../evening-sky.js';
import {loadMapScene} from '../tools/check_map_geometry.js';

const point = new Vector3(1, 5, 6);
function run(mode, opts = {}) {
  const d = createAfterHours(() => 0.32),
    starts = [],
    phases = new Set();
  let last,
    peak = 0;
  for (let i = 0; i < 2400; i++) {
    const e = d.tick(0.25, {mode, active: true, zone: 'gallery', ...opts}, () => point);
    phases.add(e.phase);
    if (e.phase === 'signal' && last !== e.phase) starts.push({at: i / 4, kind: e.kind});
    last = e.phase;
    peak = Math.max(peak, e.loss);
  }
  return {starts, phases: [...phases], peak};
}
test('opening, recovery, non-repetition and different pacing for an occupied room', () => {
  const a = run('free');
  assert.deepEqual(a.phases, ['idle', 'hush', 'signal', 'echo', 'release']);
  assert.ok(a.starts[0].at > 17 && a.starts[0].at < 40);
  assert.ok(a.starts.length >= 4 && a.peak <= 0.86);
  for (let i = 1; i < a.starts.length; i++) {
    assert.notEqual(a.starts[i].kind, a.starts[i - 1].kind);
    assert.ok(a.starts[i].at - a.starts[i - 1].at >= 50);
  }
  assert.ok(run('free', {players: 4}).starts[0].at > a.starts[0].at);
  assert.ok(run('free', {pool: 1}).starts[0].at > a.starts[0].at);
  assert.ok(run('free', {quietMode: true}).starts.length < a.starts.length);
});
test('no Chaos horror or unknown profile, no shared local outages, no seeker decoys', () => {
  for (const mode of ['chaos', 'lobby', null]) assert.deepEqual(run(mode).phases, ['idle']);
  const seek = run('seek', {shared: true});
  assert.ok(seek.starts.length > 0 && seek.starts.every((s) => s.kind === 'relay'));
  for (const mode of ['seek', 'hunt', 'operators', 'free']) {
    assert.equal(run(mode, {shared: true}).peak, 0);
    assert.equal(run(mode, {quietMode: true}).peak, 0);
    assert.equal(run(mode, {blocked: true}).starts.length, 0);
    assert.equal(run(mode, {active: false}).starts.length, 0);
  }
  assert.ok(run('operators').starts.length > run('free').starts.length);
  assert.ok(run('hunt').starts.every((s) => !['footfall', 'bell'].includes(s.kind)));
});
test('blocking, hidden frames, reset and round changes cannot resume a stale event', () => {
  const d = createAfterHours(() => 0.5),
    state = {active: true, mode: 'free', zone: 'corridor'};
  const tick = (s) => d.tick(0.25, {...state, ...s}, () => point);
  for (const stop of [{active: false}, {blocked: true}, {round: 2}, {mode: 'chaos'}]) {
    d.reset();
    tick();
    assert.ok(d.review('relay'));
    for (let i = 0; i < 13; i++) tick();
    assert.equal(tick().phase, 'signal');
    assert.equal(tick(stop).phase, 'idle');
    assert.equal(tick().loss, 0);
  }
});
test('filming light is a pure function of server clip time on late join', () => {
  const lamps = [point, point.clone().multiplyScalar(2)];
  const snapshot = {phase: 'filming', now: 33000};
  assert.deepEqual(takeLight(snapshot, 1, lamps), {point, loss: 0.86});
  assert.equal(takeLight({...snapshot, now: 38000}, 1, lamps).point, lamps[1]);
  assert.equal(takeLight(snapshot, 2, lamps), null);
  assert.equal(takeLight({...snapshot, phase: 'review'}, 1, lamps), null);
  assert.equal(takeLight(snapshot, 1, []), null);
});
test('shader wrapper preserves upstream compile, bindings and output, excludes glass', () => {
  for (const name of ['floor_f2', 'fluor_tube', 'vertical_blind', 'pot_white', 'wall_class']) {
    const m = new MeshStandardMaterial({name});
    let passed;
    m.onBeforeCompile = (shader, r) => {
      passed = [shader, r];
    };
    eveningReceiver(m);
    const s = {...ShaderLib.standard, uniforms: {}};
    m.onBeforeCompile(s, 42);
    assert.deepEqual(passed, [s, 42]);
    assert.ok(s.uniforms.eveningSheet && s.fragmentShader.includes('#include <opaque_fragment>'));
    assert.equal(s.fragmentShader.match(/uniform sampler2D eveningSheet/g).length, 1);
  }
  const glass = new MeshStandardMaterial({name: 'glass', transparent: true});
  const raw = glass.onBeforeCompile;
  eveningReceiver(glass);
  assert.equal(glass.onBeforeCompile, raw);
});
test('no lamp light runs on past the plan, and the far end of the street sinks into the sky behind it', () => {
  const wall = new MeshStandardMaterial({name: 'brick_nis_yellow'}), shader = {...ShaderLib.standard, uniforms: {}};
  eveningReceiver(wall);
  wall.onBeforeCompile(shader, 1);
  const text = shader.fragmentShader;
  assert.equal(shader.uniforms.openAir, openAir);
  assert.match(text, /texture2D\(eveningSheet, vec2\(uv\.x, \(uv\.y\+level\)\/6\.\)\) \* \(1\.-smoothstep\(0\.,3\.,pastPlan\(p\)\)\)/);
  assert.match(text, /if \(sky > 0\.\) \{[^}]+vec3 air = \(horizon\+afterglow\(ray\)\)[^}]+mix\(outgoingLight, air, [^;]+\*sky\);\s+\}/);
  assert.equal(text.split(horizonLight).length, 2, 'the light of the horizon is told once');
  assert.ok(createEveningSky().material.fragmentShader.includes(horizonLight), 'and the sky has the same one');
});
test('the same lamps are out for everyone, on every storey', () => {
  const out = (x, y, z) => lampOut(new Vector3(x, y, z));
  for (const y of [3, 6.6, 9.35]) {
    let dead = 0;
    for (let x = 2; x < 138; x += 2.4) for (let z = 2; z < 96; z += 2.4) {
      dead += out(x, y, z);
      // Two exports of one lamp may differ by a hair.
      if (Math.abs(x % 1 - .5) > .1 && Math.abs(z % 1 - .5) > .1) assert.equal(out(x + .02, y, z - .02), out(x, y, z));
    }
    const share = dead / (57 * 40);
    assert.ok(share > 0.15 && share < 0.45, 'storey share ' + share);
  }
});
test('RC07 map gives real fixtures, empty labs and clear public circulation', async () => {
  const dist = new URL('../dist/room-305/', import.meta.url);
  const map = JSON.parse(await readFile(new URL('school-map.json', dist)));
  // CI may run before assembly of the derived preview GLB.
  const parts = await Promise.all(
    [0, 1].map((i) => readFile(new URL('../preview-assets/room-305/school.glb.part' + i, import.meta.url)))
  );
  const model = await loadMapScene(Buffer.concat(parts));
  const field = buildEveningField(model);
  assert.ok(field.anchors.length >= 100 && field.bulbs.length >= 10);
  // A quarter or so of the school is dark, and never a whole wing.
  const dead = 1 - field.anchors.length / field.lamps;
  assert.ok(dead > 0.12 && dead < 0.42, 'dead share ' + dead);
  const night = field.texture.image.data.slice(), sum = (bytes) => bytes.reduce((total, v, i) => total + (i % 4 ? 0 : v), 0);
  field.allLamps(true);
  assert.ok(sum(field.texture.image.data) > sum(night) * 1.1);
  field.allLamps(false);
  assert.deepEqual(field.texture.image.data, night);
  const sample = (id) => field.sample(new Vector3(...map.spawns.find((s) => s.id === id).position));
  assert.ok(sample('physics-room').room);
  assert.ok(!sample('glass-gallery').room);
  const gallery = new Vector3(...map.spawns.find((s) => s.id === 'glass-gallery').position);
  assert.equal(eveningZone(gallery, 'floor_f2', 'corridor', sample('glass-gallery'), map), 'gallery');
  for (const [x, y, z, zone] of [
    [133, 4.28, 83.5, 'hall'],
    [22, 1.65, 83, 'gym'],
    [37.82, 9.27, 39.35, '305'],
  ]) {
    const eye = new Vector3(x, y, z);
    assert.equal(eveningZone(eye, '', 'corridor', field.sample(eye), map), zone);
  }
  field.texture.dispose();
});
