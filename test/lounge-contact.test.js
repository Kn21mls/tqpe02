import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Matrix4, Object3D, Scene, Vector3} from 'three';
import {createLoungeContact, loungeContactCandidates, loungeContactFootprint} from '../lounge-contact.js';

const p = new Vector3(66.6, 4.1, 26.75);
const candidate = () => ({
  family: 'sofa', centre: p.clone(), home: p.clone(), size: new Vector3(2.12, 1, 2.12),
  parts: [{
    matrix: new Matrix4().makeRotationY(Math.PI / 4).setPosition(p),
    local: [new Vector3(-1, 0, -.5), new Vector3(1, 0, .5)],
  }],
});
const rc07 = '93dc77f6a176cd26f91ac7544fde2fa4b365791fca557e3a5283ac6f12d108d6';

test('lounge ground shading requires the pinned geometry and measures undiagonalized coverage', () => {
  const item = candidate();
  assert.deepEqual(loungeContactCandidates([item], 'legacy'), []);
  assert.deepEqual(loungeContactCandidates([item, {...item, family: 'bag'}], rc07), [item]);
  const span = loungeContactFootprint(item);
  assert.ok(Math.abs(span.width - 2) < 1e-10);
  assert.ok(Math.abs(span.depth - 1) < 1e-10);
});

test('one visual draw tracks resting props and hides unsupported, carried and far items', () => {
  const scene = new Scene(), item = candidate(), pose = new Matrix4();
  const look = p.clone().setY(5.2);
  let samples = 0;
  const contact = createLoungeContact(scene, [item], (x, bottom) => {
    samples++;
    return x < 67.3 && bottom < 3.9 ? 3.6 : null;
  });
  assert.equal(scene.children.length, 1);
  const [shade] = scene.children;
  assert.equal(contact.update(look), true);
  assert.equal(shade.count, 1);
  assert.equal(contact.update(look), false);
  assert.equal(samples, 1);
  const prop = new Object3D();
  prop.position.copy(p).add(new Vector3(.2, 0, 0));
  item.prop = {mesh: prop};
  assert.equal(contact.update(look), true);
  shade.getMatrixAt(0, pose);
  assert.ok(Math.abs(pose.elements[12] - (p.x + .2)) < 1e-5);
  prop.position.y += .5;
  assert.equal(contact.update(look), true);
  assert.equal(shade.count, 0);
  prop.position.copy(p).setX(67.9);
  assert.equal(contact.update(look), false);
  assert.equal(shade.count, 0);
  prop.position.copy(p);
  prop.rotation.set(.4, 0, 0);
  assert.equal(contact.update(look), false);
  assert.equal(shade.count, 0);
  prop.rotation.set(0, .2, 0);
  assert.equal(contact.update(look), true);
  assert.equal(shade.count, 1);
  assert.equal(contact.update(look.clone().setY(8.5)), true);
  assert.equal(shade.count, 0);
  contact.dispose();
  assert.equal(scene.children.length, 0);
});
