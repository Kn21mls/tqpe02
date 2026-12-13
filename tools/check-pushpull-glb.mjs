// Optional actual-map diagnostic. Invoke from the repository: node tools/check-pushpull-glb.mjs
// This is not a browser test: it sets the camera to an inspected, walkable fixture and
// exercises the genuine Rapier bodies created from the school's unchanged geometry.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PerspectiveCamera, Raycaster, Scene, Vector3, Mesh} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {acceleratedRaycast, computeBoundsTree} from 'three-mesh-bvh';
import {installDoors} from '../doors.js';
import {preparePhysics, createSchoolPhysics} from '../school-physics.js';
import {scanSchoolProps} from '../school-props.js';

const mapHash = 'd61c2ff1fe8ce791fad3e165a74e39bf0a0a3c1cb1df8f81c4e3c0f63e8d0e66';
const dist = new URL('../dist/', import.meta.url);
const map = JSON.parse(readFileSync(new URL('school-map.json', dist), 'utf-8'));
assert.equal(map.geometry.sha256, mapHash, 'fixture belongs only to the known school GLB');
const source = readFileSync(new URL(map.geometry.url, dist));
assert.equal(createHash('sha256').update(source).digest('hex'), mapHash, 'original map bytes');
const jsonLength = source.readUInt32LE(12);
const doc = JSON.parse(source.subarray(20, 20 + jsonLength));
// Node cannot decode image textures; remove only texture references while keeping every
// primitive, node, material name and binary geometry byte unchanged.
function omitTextures(value) {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (/Texture$/.test(key)) delete value[key];
    else omitTextures(child);
  }
}
omitTextures(doc.materials);
delete doc.images;
delete doc.textures;
delete doc.samplers;
const rawJson = Buffer.from(JSON.stringify(doc));
const json = Buffer.concat([rawJson, Buffer.alloc((4 - rawJson.length % 4) % 4, 32)]);
const header = Buffer.from(source.subarray(0, 20));
header.writeUInt32LE(json.length + source.length - jsonLength, 8);
header.writeUInt32LE(json.length, 12);
const packed = Buffer.concat([header, json, source.subarray(20 + jsonLength)]);
const {scene: model} = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  .parseAsync(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength), '');
Mesh.prototype.raycast = acceleratedRaycast;
model.updateMatrixWorld(true);
model.traverse(node => {
  if (node.isMesh && !node.geometry.boundsTree) computeBoundsTree.call(node.geometry);
});
await preparePhysics();

const yaw = -.7856880109274352, pitch = -.533908911619223;
const staging = new Vector3(64.10813, 5.22009765625, 29.73395);
const centre = new Vector3(65.3046875, 4, 28.5380859375);
const fixtureId = 'leather_red#s0jka1';
const ray = new Raycaster();
ray.firstHitOnly = true;
const directions = [['W', 1, 0], ['S', -1, 0], ['D', 0, 1], ['A', 0, -1]];
for (const [axis, forward, strafe] of directions) {
  const room = model.clone(true), scene = new Scene(), camera = new PerspectiveCamera();
  camera.position.copy(staging);
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
  scene.add(room, camera);
  const doors = installDoors(room, {extended: true});
  scene.updateMatrixWorld(true);
  const meshes = [];
  room.traverse(node => { if (node.isMesh) meshes.push(node); });
  const fixture = scanSchoolProps(meshes).entries.find(entry => entry.id === fixtureId);
  assert.ok(fixture && fixture.mass === 40 && fixture.parts.length === 10 && fixture.centre.distanceTo(centre) < .01,
    'exact 40 kg real-map fixture');
  const game = createSchoolPhysics({
    scene, meshes, doors, camera,
    hit(position, direction, far) {
      ray.set(position, direction); ray.far = far;
      return ray.intersectObjects(meshes.filter(object => object.visible), false)[0];
    },
  });
  try {
    const target = game.reviewFurniture();
    assert.ok(target.aimed >= 0, 'ordinary ray reaches sofa at fixture pose');
    const aimed = target.entries[target.aimed];
    assert.equal(aimed.name, 'leather_red');
    assert.ok(aimed.centre.distanceTo(centre) < .01);
    assert.equal(game.grab(false), true);
    assert.equal(game.heldInfo()?.mass, 40);
    const initialContact = game.gripContact();
    assert.equal(initialContact.id, fixtureId);
    assert.ok(initialContact.normal && Math.abs(Math.hypot(...initialContact.normal) - 1) < .001);
    const step = 1 / 60;
    const body = game.reviewFurniture().entries[aimed.id].visual;
    const initial = body.position.clone();
    for (let n = 0; n < 35; n++) game.update(step, 1.62, {dx: 0, dz: 0, active: false});
    const before = body.position.clone();
    assert.ok(Math.hypot(before.x - initial.x, before.z - initial.z) < .015, 'idle grip does not propel this sofa');
    if (axis === 'W') {
      const initialYaw = body.quaternion.clone();
      game.adjustHold({turn: Math.PI/4});
      for (let n=0;n<90;n++) game.update(step,1.62,{dx:0,dz:0,active:false});
      const angle = body.quaternion.angleTo(initialYaw);
      console.log('40 kg sofa pivot:', angle, 'height change:', body.position.y-initial.y);
      assert.ok(angle>.52 && angle<1.04, 'pivot against floor friction, in radians: '+angle);
      assert.ok(Math.abs(body.position.y-initial.y)<.04);
      assert.deepEqual(game.gripContact()?.local, initialContact.local);
      game.adjustHold({turn: -Math.PI/4});
      for (let n=0;n<90;n++) game.update(step,1.62,{dx:0,dz:0,active:false});
      assert.ok(body.quaternion.angleTo(initialYaw)<.18,'can reverse pivot');
      before.copy(body.position);
    }
    const worldAxis = new Vector3(-Math.sin(yaw) * forward + Math.cos(yaw) * strafe, 0,
      -Math.cos(yaw) * forward - Math.sin(yaw) * strafe);
    for (let n = 0; n < 35; n++) {
      camera.position.addScaledVector(worldAxis, .62 * step);
      camera.updateMatrixWorld(true);
      game.update(step, 1.62, {dx: worldAxis.x * .62 * step, dz: worldAxis.z * .62 * step, active: true});
    }
    const delta = body.position.clone().sub(before);
    const along = delta.dot(worldAxis);
    assert.ok(along > .14, axis + ' moves on the requested axis');
    assert.ok(Math.abs(delta.y) < .09, axis + ' stays on the floor');
    assert.equal(game.heldInfo()?.mass, 40);
    assert.deepEqual(game.gripContact().local, initialContact.local, 'anchor stays fixed in prop local coordinates');
    const q0 = body.quaternion.clone(), qIdentity = q0.clone().identity();
    const twist = q0.angleTo(qIdentity);
    if (axis === 'A' || axis === 'D') assert.ok(twist > .04, 'off-centre planar drive produces corner torque');
    const beforeRelease = body.position.clone();
    game.update(step, 1.62, null);
    assert.equal(game.heldInfo(), null, axis + ' release detaches');
    for (let n = 0; n < 8; n++) game.update(step, 1.62, null);
    const coast = body.position.clone().sub(beforeRelease).dot(worldAxis);
    assert.ok(coast > .005, 'furniture coasts forward after grip release: ' + coast);
    const afterCoast = body.position.clone();
    for (let n = 0; n < 23; n++) game.update(step, 1.62, null);
    assert.ok(body.position.distanceTo(afterCoast) < .03, 'floor friction settles released furniture');
    console.log(`${axis}: ${along.toFixed(3)} m, height drift ${(delta.y * 1000).toFixed(3)} mm, rotation ${(twist * 180 / Math.PI).toFixed(1)}°, released coast ${(coast * 100).toFixed(1)} cm`);
  } finally { game.dispose(); }
}
console.log(`PASS: actual GLB and Rapier, ${fixtureId}, all four directions. Not browser/player acceptance.`);
