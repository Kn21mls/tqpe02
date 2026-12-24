import test from 'node:test';
import assert from 'node:assert/strict';
import {MeshStandardMaterial, ShaderLib, Vector3, Vector4} from 'three';
import {createHuntLights} from '../hunt-lights.js';
import {eveningReceiver, huntShade} from '../after-hours-field.js';

const feet = new Vector3(60, 3.6, 50), eye = (x) => new Vector3(60 + x, 5.2, 50);
function settle(lights, mode, seconds = 3, calm = true) {
  for (let t = 0; t < seconds; t += 1 / 60) lights.update(1 / 60, feet, mode, calm);
}
test('lamps go down around the Hall Monitor only, deepest in a chase, and return', () => {
  const lights = createHuntLights(new Vector4());
  assert.equal(lights.at(eye(1)), 0);
  settle(lights, 'patrol');
  const patrol = lights.at(eye(1));
  assert.ok(patrol > .85 && patrol < .91);
  assert.equal(lights.at(eye(12)), 0);
  assert.equal(lights.at(new Vector3(60, 1.6, 50)), 0, 'the storey below stays lit');
  settle(lights, 'chase');
  assert.ok(lights.at(eye(1)) > .99);
  settle(lights, null);
  assert.ok(lights.at(eye(1)) < .01, 'light is back when the round is over');
});
test('darkness fades in, starts again on another storey and leaves nothing behind', () => {
  const shade = new Vector4(), lights = createHuntLights(shade);
  lights.update(1 / 60, feet, 'chase');
  assert.ok(shade.w < .06);
  settle(lights, 'chase');
  lights.update(1 / 60, new Vector3(60, .02, 50), 'chase');
  assert.ok(shade.w < .06 && Math.floor(shade.z) === 0);
  assert.equal(lights.reset(), true);
  assert.equal(shade.w, 0);
  assert.equal(lights.reset(), false);
});
test('the edge shivers slower than three flashes a second and stands still when calm', () => {
  const shade = new Vector4(), lights = createHuntLights(shade), reach = [];
  for (let i = 0; i < 1800; i++) { lights.update(1 / 60, feet, 'chase'); reach.push(shade.z); }
  assert.ok(reach.every((z) => Math.floor(z) === 1));
  let turns = 0;
  for (let i = 2; i < reach.length; i++) turns += (reach[i] - reach[i - 1]) * (reach[i - 1] - reach[i - 2]) < 0;
  assert.ok(turns / 2 / 30 < 3 && turns > 10, 'cycles a second ' + turns / 60);
  settle(lights, 'chase', .1);
  assert.equal(shade.z, 1.5);
});
test('school surfaces share the one shade', () => {
  const material = new MeshStandardMaterial({name: 'floor_f2'});
  material.onBeforeCompile = () => {};
  eveningReceiver(material);
  const shader = {...ShaderLib.standard, uniforms: {}};
  material.onBeforeCompile(shader);
  assert.equal(shader.uniforms.huntShade, huntShade);
  assert.equal(shader.fragmentShader.match(/float huntLit\(/g).length, 1);
});
