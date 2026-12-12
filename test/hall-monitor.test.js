import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createHallMonitor} from '../hall-monitor.js';

test('the chase animation bends the exported skeleton without changing the cached asset', async () => {
  const asset = new URL('../dist/characters/hall-monitor-v1.glb', import.meta.url);
  const bytes = await readFile(asset);
  const {scene} = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), ''
  );
  const actor = createHallMonitor(scene);
  let arm, sourceArm;
  for (const [root, assign] of [[actor.root, bone => { arm = bone; }], [scene, bone => { sourceArm = bone; }]]) {
    root.traverse(object => {
      if (object.isBone && object.userData.name === 'upper_arm.L') assign(object);
    });
  }
  assert.ok(arm && sourceArm);
  const rest = sourceArm.quaternion.clone();
  actor.walk(1 / 60, .12, .4, true);
  assert.ok(arm.quaternion.angleTo(rest) > .15);
  assert.ok(sourceArm.quaternion.angleTo(rest) < .001);
  const findSurface = (root, name) => {
    let material;
    root.traverse(part => { if (part.material?.name === name) material = part.material; });
    return material;
  };
  const piping = 'Uniform | grey piping';
  const cloth = 'Uniform | worn navy twill';
  assert.equal(findSurface(actor.root, piping).vertexColors, false);
  assert.equal(findSurface(scene, piping).vertexColors, true);
  assert.equal(findSurface(actor.root, cloth).vertexColors, true);
  assert.notEqual(findSurface(actor.root, cloth), findSurface(scene, cloth));
  for(let i=0; i<100; i++) actor.walk(1/60, 0, .4);
  assert.ok(arm.quaternion.angleTo(rest) < .001);
  actor.dispose();
});
