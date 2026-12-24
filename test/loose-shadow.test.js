import assert from 'node:assert/strict';
import test from 'node:test';
import {Matrix4, Scene, Vector3} from 'three';
import {createLooseShadows} from '../contact-shadow.js';

const spot = (shadows, i) => {
  const e = new Matrix4();
  shadows.mesh.getMatrixAt(i, e);
  return {wide: e.elements[0], weight: e.elements[5], at: new Vector3().setFromMatrixPosition(e)};
};

test('a loose thing keeps its shadow on the floor and loses it in the air', () => {
  const scene = new Scene(), shadows = createLooseShadows(scene, 2);
  shadows.place(0, 4, 1, 5, .15, 0);
  const resting = spot(shadows, 0);
  assert.ok(resting.weight > .7);
  assert.ok(resting.at.y > 1 && resting.at.y < 1.03);
  shadows.place(0, 4, 1, 5, .15, .35);
  const low = spot(shadows, 0);
  assert.ok(low.weight < resting.weight && low.weight > 0 && low.wide > resting.wide);
  shadows.place(0, 4, 1, 5, .15, 3);
  assert.equal(spot(shadows, 0).weight, 0);
  shadows.clear(1);
  assert.equal(spot(shadows, 1).wide, 0);
  shadows.dispose();
  assert.equal(scene.children.length, 0);
});
