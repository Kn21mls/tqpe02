import assert from 'node:assert/strict';
import test from 'node:test';
import {PerspectiveCamera, Scene, Vector3} from 'three';
import {createHorrorDirector} from '../horror-director.js';
import {createSoloSession} from '../solo.js';

test('the seeded opportunity rate is reproducible and between 5% and 10%', () => {
  function count(seed) {
    let calls = 0;
    const random = () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    for (let visit = 0; visit < 2000; visit++) {
      const director = createHorrorDirector({random, tryCue: () => { calls++; return true; }});
      director.update(90, true); // one quiet window, valid fixture in each visit
    }
    return calls;
  }
  const total = count(74);
  assert.equal(count(74), total);
  assert.ok(total >= 100 && total <= 200, `eligible cue rate: ${total / 20}%`);
});

test('quiet gate, no retry on unsuitable geometry, repeat suppression and disposal', () => {
  let tries = 0;
  let valid = false;
  const director = createHorrorDirector({random: () => 0, tryCue: () => { tries++; return valid; }});
  assert.equal(director.update(45, false), false);
  assert.equal(director.update(3, true), false);
  director.noteActivity();
  assert.equal(director.update(4, true), false); // tries, but geometry is obstructed
  assert.equal(tries, 1);

  valid = true;
  assert.equal(director.update(37, true), false); // no geometry retry
  assert.equal(director.update(1, true), true);
  assert.equal(director.update(90, true), false);
  assert.equal(tries, 2);
  assert.equal(director.update(45, true), true);
  assert.equal(tries, 3);
  director.dispose();
  assert.equal(director.update(450, true), false);
  assert.equal(tries, 3);
});

test('a window expires while busy and does not stack after a long pause', () => {
  let tried = 0;
  const director = createHorrorDirector({random: () => 0, tryCue: () => { tried++; return true; }});
  director.update(45, false);
  director.update(14, false);
  assert.equal(director.update(4, true), false);
  assert.equal(tried, 0);
  assert.equal(director.update(150, true), true);
  assert.equal(tried, 1);
});

test('solo director owns appearance, preserves the 0.2s gaze rule and resets on exit', () => {
  const lines = [];
  const scene = new Scene();
  const camera = new PerspectiveCamera(72, 16 / 9, .1, 100);
  camera.position.y = 1.52;
  camera.updateMatrixWorld();
  const game = () => createSoloSession({
    scene, observer: true, directorRandom: () => 0, onRecognized: line => lines.push(line),
    hit: (point, direction) => direction.y === -1 ? {point: new Vector3(point.x, 0, point.z)} : null,
  });
  const play = game();
  play.update(.02, camera, 1.52, 44);
  assert.equal(play.observer.visible, false);
  play.update(.02, camera, 1.52, 1);
  assert.equal(play.observer.visible, true);
  const head = play.observer.position.clone().add(new Vector3(0, 1.28, 0));
  assert.ok(Math.abs(head.clone().project(camera).x) >= .70);
  camera.lookAt(head);
  camera.updateMatrixWorld();
  play.update(.02, camera, 1.52, .01);
  play.update(.02, camera, 1.52, .19);
  assert.equal(play.observer.visible, true);
  assert.equal(lines.length, 0);
  play.update(.02, camera, 1.52, .01);
  assert.equal(play.observer.visible, false);
  play.update(.02, camera, 1.52, 1);
  assert.equal(lines.length, 1);
  assert.ok(Math.abs(lines[0] - .5) < 1e-6);
  play.dispose();
  assert.equal(scene.children.length, 0);
  const revisited = game();
  revisited.update(.02, camera, 1.52, 1);
  assert.equal(revisited.observer.visible, false);
  revisited.dispose();
});

test('a background render cannot spend a foreground opportunity or emit an anomaly', () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(72, 16 / 9, .1, 100);
  camera.position.y = 1.52;
  camera.updateMatrixWorld();
  let lightSteps = 0, lightResets = 0;
  const play = createSoloSession({
    scene, observer: true, directorRandom: () => 0,
    corridorCue: {update() { lightSteps++; return false; }, tryCue: () => false, reset() { lightResets++; return true; }},
    hit: (point, direction) => direction.y === -1 ? {point: new Vector3(point.x, 0, point.z)} : null,
  });
  play.update(.02, camera, 1.52, 41);
  assert.equal(lightSteps, 1);
  assert.equal(play.observer.visible, false);
  // Normal rendering can race visibility loss. No observer/light simulation
  // or director time may advance during those callbacks.
  assert.equal(play.update(.02, camera, 1.52, 45, true, false, false, false), true,
    'hidden cleanup marks a dark last frame dirty');
  assert.equal(play.observer.visible, false);
  assert.equal(lightSteps, 1);
  assert.equal(lightResets, 1, 'a hidden frame restores the lights and ballast');
  play.update(.02, camera, 1.52, 3.99);
  assert.equal(play.observer.visible, false);
  play.update(.02, camera, 1.52, .02);
  assert.equal(play.observer.visible, true);
  play.dispose();
});

test('ordinary free exploration never arms the local watcher or the corridor blackout', () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(72, 16 / 9, .1, 100);
  camera.position.y = 1.62;
  camera.updateMatrixWorld();
  const forbidden = () => assert.fail('no local horror trigger in an ordinary visit');
  const play = createSoloSession({
    scene, hit:forbidden, directorRandom:forbidden, onObserverStep:forbidden,
    onRecognized:forbidden, corridorCue:{update:forbidden, tryCue:forbidden, reset:forbidden},
  });
  assert.equal(play.observer, undefined);
  for (let i = 0; i < 2400; i++) {
    assert.equal(play.update(.05, camera, 1.62, .25, true, i % 16 === 0), false);
  }
  assert.equal(play.observer, undefined);
  play.dispose();
  assert.equal(scene.children.length, 0);
});
