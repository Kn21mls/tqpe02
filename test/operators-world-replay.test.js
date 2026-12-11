import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Scene, PerspectiveCamera} from 'three';
import {createOperatorsWorldReplay} from '../operators-world-replay.js';

test('school replay renders on a separate camera and disposes its scoped actor/event layer', () => {
  const scene = new Scene(), live = new PerspectiveCamera(72, 1.6);
  live.position.set(8, 5, 1);
  const replay = createOperatorsWorldReplay(scene);
  const layer = scene.children[0];
  assert.equal(replay.view(live), null);
  const frame = {at:1000, camera:[13, 2, 9, .9, -.2],
    actors:[['a', [13, 3, 6, 0, 0]]], events:[{at:750, position:[13, 2, 5], kind:'stunt'}]};
  replay.setFrame(frame);
  const view = replay.view(live);
  assert.notEqual(view, live);
  assert.deepEqual(view.position.toArray(), [13, 2, 9]);
  assert.deepEqual(live.position.toArray(), [8, 5, 1]);
  assert.equal(view.fov, 72);
  assert.equal(view.rotation.y, .9);
  assert.equal(view.rotation.x, -.2);
  assert.equal(layer.children[0].visible, true);
  assert.equal(layer.children[1].visible, false);
  assert.equal(layer.children[3].visible, true);
  replay.setFrame({...frame, at:1800, actors:[]});
  assert.ok(layer.children.every(mesh => !mesh.visible));
  replay.setFrame(null);
  assert.equal(layer.visible, false);
  replay.dispose();
  assert.equal(scene.children.length, 0);
});

test('door film angles apply only within replay rendering and restore on an error', () => {
  const scene = new Scene(), replay = createOperatorsWorldReplay(scene);
  const doors = new Map([['x', new Scene()], ['y', new Scene()]]);
  const x = doors.get('x'), y = doors.get('y');
  x.rotation.y = .45;
  y.rotation.y = .9;
  replay.setFrame({at:0, camera:[0,0,0,0], actors:[],events:[],doors:[['x',-1]]});
  assert.throws(() => replay.withDoors(doors, () => {
    assert.equal(x.rotation.y, -Math.PI/2);
    assert.equal(y.rotation.y, 0);
    throw new Error('render failed');
  }), /render failed/);
  assert.equal(x.rotation.y, .45);
  assert.equal(y.rotation.y, .9);
});
