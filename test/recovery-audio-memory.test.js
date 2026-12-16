import test from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera, Vector3} from 'three';
import {createRoomMemory} from '../room-memory.js';

const eye = 1.62;
function room() {
  const camera = new PerspectiveCamera();
  camera.position.y = eye;
  camera.updateMatrixWorld();
  const surfaces = (p, d, max) => {
    if (d.y === -1) return {point: new Vector3(p.x, 0, p.z)};
    if (d.y === 1 && max > 2.5) return {point: new Vector3(p.x, 4, p.z)};
    return null;
  };
  const starts = [];
  let clears = 0;
  const beat = {
    start(kind, sound) { starts.push({kind, point: sound.point.clone()}); return true; },
    update() { return true; },
    cancel() { clears++; },
  };
  return {camera, beat, starts, surfaces, get clears() { return clears; }};
}

test('a partition can occlude the fixed cue even when the listener has not moved', () => {
  const q = room();
  let doorClosed = false;
  const memory = createRoomMemory((p,d,max) => doorClosed && d.z > .1
    ? {point:p.clone().addScaledVector(d, max * .5)}
    : q.surfaces(p,d,max), q.beat, () => .15);
  memory.update(1.3, q.camera, false);
  assert.equal(memory.trySound(q.camera, eye, 1, 'step'), true);
  assert.ok(q.starts[0].point.z > 3);
  memory.update(.2,q.camera,false);
  assert.equal(memory.playing,true);
  doorClosed = true;
  memory.update(.05,q.camera,false);
  assert.equal(memory.playing,false);
  assert.equal(q.clears,1);
  assert.deepEqual(q.camera.position.toArray(), [0,eye,0]);
});

test('a brief return does not compete for a cue requiring an established sound memory', () => {
  const q = room();
  const memory = createRoomMemory(q.surfaces,q.beat,()=>.15);
  memory.update(.5,q.camera,false);
  q.camera.position.x = 7;
  memory.update(.5,q.camera,true);
  q.camera.position.x = 0;
  memory.update(.5,q.camera,true);
  assert.equal(memory.trySound(q.camera,eye,1,'hush'),false);
  assert.equal(memory.trySound(q.camera,eye,1),true);
  assert.deepEqual(q.starts.map(event=>event.kind),['after']);
  memory.clear();
});
