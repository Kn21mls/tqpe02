import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {Vector3} from 'three';
import {createHallMonitor} from '../hall-monitor.js';
import {createMonitorGait, lensHeight} from '../monitor-gait.js';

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

test('from his own eyes he goes on his hands: palms on the floor, shoulders under the lens, no legs', async () => {
  const bytes = await readFile(new URL('../dist/characters/hall-monitor-v1.glb', import.meta.url));
  const {scene} = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const actor = createHallMonitor(scene, {firstPerson: true}), gait = createMonitorGait();
  const bone = name => {
    let found;
    actor.root.traverse(object => { if (object.isBone && object.userData.name === name) found = object; });
    return found.getWorldPosition(new Vector3());
  };
  const shown = new Set();
  actor.root.traverse(object => { if (object.isMesh || object.isSkinnedMesh) { let on = true; for (let at = object; at; at = at.parent) on &&= at.visible; if (on) shown.add(object.name); } });
  assert.ok([...shown].some(name => /hand/.test(name)) && ![...shown].some(name => /head|neck|chest|thigh|shin/.test(name)));
  const feet = new Vector3(3, 0, -7), lens = new Vector3(), yaw = .7;
  let worst = 0, contacts = 0;
  for (let i = 0; i < 300; i++) {
    const dx = -Math.sin(yaw) * .06, dz = -Math.cos(yaw) * .06;
    feet.x += dx; feet.z += dz;
    gait.update(1 / 60, feet, yaw, dx, dz);
    lens.copy(feet).y += lensHeight + gait.dip;
    actor.root.position.copy(feet);
    actor.root.rotation.y = yaw;
    actor.root.updateMatrixWorld(true);
    actor.crawl(gait, lens);
    if (i < 60) continue;
    const middle = bone('upper_arm.L').lerp(bone('upper_arm.R'), .5);
    assert.ok(middle.y < lens.y && middle.distanceTo(lens) < .3);
    for (const hand of gait.hands) {
      const side = hand.side < 0 ? 'L' : 'R', wrist = bone('hand.' + side), elbow = bone('forearm.' + side);
      assert.ok([wrist.x, wrist.y, wrist.z].every(Number.isFinite));
      if (!hand.down) continue;
      contacts++;
      worst = Math.max(worst, Math.hypot(wrist.x - hand.at.x, wrist.z - hand.at.z));
      assert.ok(elbow.y > wrist.y + .25, 'the elbow rides above the palm');
    }
  }
  assert.ok(contacts > 200 && worst < .06, 'wrist stays over its spot: ' + worst);
  actor.dispose();
});
