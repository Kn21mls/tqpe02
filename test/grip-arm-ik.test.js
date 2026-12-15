import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {Raycaster, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {createStudentActor} from '../student-model.js';
import {createStudentBody} from '../student-body.js';

const dt = 1 / 60;
const weights = {carry: 0, reach: 0, crouch: 0, air: 0};
const point = (actor, name) => actor.root.getObjectByName(name).getWorldPosition(new Vector3());

async function loadRig(version) {
  const bytes = await readFile(new URL(`../dist/characters/student-v${version}.glb`, import.meta.url));
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
}

function settle(actor, advance, grip, frames = 30) {
  for (let i = 0; i < frames; i++) {
    advance(Boolean(grip));
    actor.setFurnitureGrip(grip, dt);
  }
}

for (const version of [1, 2, 3]) test(`authored v${version} hands track an actual reachable world contact and release`, async () => {
  const rig = await loadRig(version);
  const body = createStudentBody(rig);
  try {
    const update = gripping => body.update(dt, 0, 0, false, 0, weights, {gripping});
    settle(body, update, null);
    const idle = point(body, 'handL');
    const target = {id: 'desk', world: [.15, 1.24, -.14], normal: [0, 0, 1], effort: .7};
    settle(body, update, target);
    assert.ok(point(body, 'handL').distanceTo(new Vector3(...target.world)) < .006, 'leading wrist meets contact');
    assert.ok(point(body, 'handR').distanceTo(new Vector3(-.03, 1.24, -.14)) < .006, 'bracing wrist beside contact');
    assert.ok(point(body, 'forearmL').y < point(body, 'upper_armL').y, 'elbow is below shoulder');

    body.root.position.set(2, .1, -3);
    body.root.rotation.y = .38;
    body.root.updateMatrixWorld(true);
    const moved = body.root.localToWorld(new Vector3(.14, 1.25, -.14));
    const normal = new Vector3(0, 0, 1).transformDirection(body.root.matrixWorld);
    settle(body, update, {...target, world: moved.toArray(), normal: normal.toArray()});
    assert.ok(point(body, 'handL').distanceTo(moved) < .006, 'tracks on translated and rotated rig');
    body.root.position.set(0, 0, 0);
    body.root.rotation.y = 0;
    settle(body, update, null, 50);
    assert.ok(point(body, 'handL').distanceTo(idle) < .025, 'returns to idle without a pose leak');
  } finally { body.dispose(); }
});

test('unreachable contact preserves actual upper-arm and forearm lengths and falls cancel the pose', async () => {
  const actor = createStudentActor(await loadRig(3));
  try {
    const grip = {id: 'desk', world: [0, .7, -2], effort: 1};
    settle(actor, gripping => actor.update(dt, {speed: .5, gripping}), grip);
    const s = point(actor, 'upper_armL'), e = point(actor, 'forearmL'), h = point(actor, 'handL');
    assert.ok(Math.abs(s.distanceTo(e) - .30) < .001);
    assert.ok(Math.abs(e.distanceTo(h) - .26) < .001);
    assert.ok(s.distanceTo(h) < .56);
    assert.ok(h.distanceTo(new Vector3(...grip.world)) > 1, 'no stretching to impossible ray hits');
    actor.update(dt, {fallen: true});
    assert.equal(actor.setFurnitureGrip(grip, dt), false);
    assert.equal(actor.clip, 'fall');
  } finally { actor.dispose(); }
});

for (const measured of [false, true]) test(`grip leaves the camera near field clear (measured: ${measured})`, async () => {
  const body = createStudentBody(await loadRig(3));
  try {
    const ray = new Raycaster(), meshes = [];
    let hair;
    body.root.traverse(mesh => {
      if (!mesh.isSkinnedMesh) return;
      if (mesh.visible) meshes.push(mesh);
      if (mesh.material.name === 'hair') hair = mesh;
    });
    settle(body, gripping => body.update(dt, 0, 0, false, 0, weights, {gripping}),
      {id: 'furniture', world: [.15, 1.24, -.14], normal: [0,0,1], effort: 1,
        ...(measured ? {brace:{left:null,right:[-.09,1.25,-.15]}, braceNormals:{left:null,right:[0,0,1]}} : {})});
    body.root.updateMatrixWorld(true);
    for (const mesh of meshes) mesh.computeBoundingSphere();
    for (const x of [-.12, 0, .12]) for (const degree of [0, 20, 45, 60]) {
      const angle = degree * Math.PI / 180;
      ray.set(new Vector3(0, 1.62, 0), new Vector3(x, -Math.sin(angle), -Math.cos(angle)).normalize());
      ray.near = .10;
      ray.far = .165;
      assert.equal(ray.intersectObjects(meshes).length, 0, 'protected lens');
    }
    assert.equal(hair.visible, false);
  } finally { body.dispose(); }
});

test('measured brace moves the offhand onto the verified surface and keeps its authored pose at an edge', async () => {
  const body = createStudentBody(await loadRig(3));
  const update = gripping => body.update(dt, 0, 0, false, 0, weights, {gripping});
  const lead = [.15, 1.24, -.14], brace = [-.09, 1.25, -.18];
  try {
    settle(body, update, {id:'steel', world:lead, normal:[0,0,1], brace:{left:null,right:brace}});
    assert.ok(point(body, 'handL').distanceTo(new Vector3(...lead)) < .006);
    assert.ok(point(body, 'handR').distanceTo(new Vector3(...brace)) < .01, point(body, 'handR').toArray());
    settle(body, update, {id:'edge', world:lead, normal:[0,0,1], brace:{left:null,right:null}});
    assert.ok(point(body, 'handL').distanceTo(new Vector3(...lead)) < .006);
    assert.ok(point(body, 'handR').distanceTo(new Vector3(...brace)) > .04,
      'do not hold the previous measured brace when the new prop edge has none');
  } finally { body.dispose(); }
});

test('v3 visible offhand eases off a vanishing brace without pulling the lead wrist off contact', async t => {
  const body = createStudentBody(await loadRig(3));
  const update = gripping => body.update(dt, 0, 0, false, 0, weights, {gripping});
  const target = {id:'same-piece', world:[.15,1.24,-.14], normal:[0,0,1],
    brace:{left:null,right:[-.09,1.25,-.18]}};
  const edge = {...target, brace:{left:null,right:null}};
  try {
    let skin;
    body.root.traverse(mesh => {
      if (mesh.isSkinnedMesh && mesh.material.name === 'skin') skin = mesh;
    });
    const right = skin.skeleton.bones.indexOf(body.root.getObjectByName('handR'));
    assert.ok(right >= 0);
    const {skinIndex, skinWeight} = skin.geometry.attributes;
    const vertexIds = [];
    for (let i = 0; i < skinIndex.count; i++) {
      if (skinIndex.getX(i) === right && skinWeight.getX(i) > .999) vertexIds.push(i);
    }
    assert.ok(vertexIds.length > 20, 'samples rendered right-hand skin, not only a transform');
    function sample() {
      body.root.updateMatrixWorld(true);
      return vertexIds.map(i => skin.getVertexPosition(i, new Vector3()).applyMatrix4(skin.matrixWorld));
    }
    const distance = (a, b) => Math.sqrt(a.reduce((sum, p, i) => sum + p.distanceToSquared(b[i]), 0) / a.length);

    settle(body, update, target);
    const held = sample();
    settle(body, update, edge, 1);
    const first = sample();
    settle(body, update, edge, 40);
    const released = sample();
    const total = distance(held, released), edgeStep = distance(held, first);
    t.diagnostic(`rendered-hand RMS: edge first frame ${(edgeStep*1000).toFixed(2)} mm, full transition ${(total*1000).toFixed(2)} mm`);
    assert.ok(total > .04, 'offhand really releases once the measured surface is gone');
    assert.ok(edgeStep > .001 && edgeStep < total * .55, 'first frame does not snap to the final offhand pose');
    assert.ok(point(body, 'handL').distanceTo(new Vector3(...target.world)) < .006);

    settle(body, update, target, 1);
    const regrip = distance(released, sample());
    t.diagnostic(`rendered-hand RMS on reacquire: ${(regrip*1000).toFixed(2)} mm in first frame`);
    assert.ok(regrip > .001 && regrip < total * .65, 'regaining a nearby brace also blends in');
    settle(body, update, target);
    assert.ok(point(body, 'handR').distanceTo(new Vector3(...target.brace.right)) < .01);
  } finally { body.dispose(); }
});

function skinEnvelope(body, side, contact, normal) {
  let skin;
  body.root.traverse(mesh => { if (mesh.isSkinnedMesh && mesh.material.name === 'skin') skin = mesh; });
  const bone = body.root.getObjectByName('hand' + side);
  const index = skin.skeleton.bones.indexOf(bone);
  const {skinIndex, skinWeight} = skin.geometry.attributes;
  const points = [];
  body.root.updateMatrixWorld(true);
  for (let i = 0; i < skinIndex.count; i++) {
    if (skinIndex.getX(i) === index && skinWeight.getX(i) > .999)
      points.push(skin.getVertexPosition(i, new Vector3()).applyMatrix4(skin.matrixWorld));
  }
  const c = new Vector3(...contact), n = new Vector3(...normal).normalize();
  const depths = points.map(p => p.sub(c).dot(n));
  return {range: [Math.min(...depths), Math.max(...depths)], count: depths.length};
}

for (const version of [2, 3]) for (const fixture of [
  {name: 'vertical face', contact: [.15,1.24,-.18], brace: [-.09,1.25,-.18], normal: [0,0,1], other: [.5,0,.8660254]},
  {name: 'top surface', contact: [.15,1.22,-.28], brace: [-.09,1.22,-.28], normal: [0,1,0], other: [0,1,0]},
]) test(`measured ${fixture.name} fits actual v${version} hand skin without changing arm lengths`, async t => {
  const body = createStudentBody(await loadRig(version));
  const update = gripping => body.update(dt, 0, 0, false, 0, weights, {gripping});
  const grip = {id: 'face', world: fixture.contact, normal: fixture.normal,
    effort: .7, brace:{left:null,right:fixture.brace}};
  try {
    settle(body, update, grip, 75);
    const before = [skinEnvelope(body, 'L', fixture.contact, fixture.normal), skinEnvelope(body, 'R', fixture.brace, fixture.other)];
    settle(body, update, {...grip, braceNormals:{left:null,right:fixture.other}}, 75);
    const after = [skinEnvelope(body, 'L', fixture.contact, fixture.normal), skinEnvelope(body, 'R', fixture.brace, fixture.other)];
    t.diagnostic(`nearest skin depth in mm (lead/brace): ${before.map(p => (p.range[0]*1e3).toFixed(1))} → ${after.map(p => (p.range[0]*1e3).toFixed(1))}`);
    for (const [i, name] of ['L', 'R'].entries()) {
      assert.ok(before[i].count > 20);
      assert.ok(after[i].range[0] >= -.001, 'no sampled hand vertex enters the actual measured face');
      assert.ok(after[i].range[0] < .028, 'hand envelope does not float far off its bracing face');
      assert.ok(after[i].range[1] < .084);
      const shoulder = point(body, 'upper_arm'+name), elbow = point(body, 'forearm'+name), wrist = point(body, 'hand'+name);
      assert.ok(Math.abs(shoulder.distanceTo(elbow) - .30) < .001);
      assert.ok(Math.abs(elbow.distanceTo(wrist) - .26) < .001);
    }
    if (version === 2 && fixture.name === 'vertical face') {
      assert.ok(before.every(p => p.range[0] < -.09), 'legacy wrist-only pose really buried the visible hands');
    }
    settle(body, update, null, 52);
    const hand = body.root.getObjectByName('handL');
    assert.ok(Math.abs(hand.quaternion.w) > .99999, 'returns its authored wrist quaternion after grip releases');
  } finally { body.dispose(); }
});
