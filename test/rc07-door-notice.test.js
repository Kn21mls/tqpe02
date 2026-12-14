import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Box3, Vector3} from 'three';
import {installDoors, roomDoorKeys, splitParts} from '../doors.js';
import {loadMapScene} from '../tools/check_map_geometry.js';

test('RC07 door notice lies on its leaf and moves with it; wall notices remain static', async () => {
  const bytes = Buffer.concat([0,1].map(i => readFileSync(
    new URL('../preview-assets/room-305/school.glb.part' + i, import.meta.url))));
  const scene = await loadMapScene(bytes);
  const body = 'paper_notice', print = 'V54 • Печать на памятках';
  const batches = [];
  scene.traverse(o => { if (o.isMesh && [body, print].includes(o.material.name)) batches.push(o); });
  const doors = installDoors(scene, {extended:true, room305:true});
  assert.equal(roomDoorKeys(doors).size, 89);
  const notices = [...doors].filter(([mesh]) => [body, print].includes(mesh.material.name));
  assert.equal(notices.filter(([mesh]) => mesh.material.name === body).length, 1);
  assert.equal(notices.filter(([mesh]) => mesh.material.name === print).length, 6);
  assert.equal(new Set(notices.map(([,hinge]) => hinge)).size, 1);
  const hinge = notices[0][1];
  const notice = notices.find(([mesh])=>mesh.material.name === body)[0];
  const points = splitParts(notice).flatMap(part=>part.points).map(v => hinge.worldToLocal(notice.localToWorld(v)));
  const bounds = new Box3().setFromPoints(points), leaf=hinge.userData.leafBounds;
  assert.ok(bounds.max.z-bounds.min.z < .012);
  assert.ok(bounds.min.x > leaf.min.x && bounds.max.x < leaf.max.x);
  assert.ok(bounds.max.z >= leaf.max.z && bounds.max.z < leaf.max.z+.015);
  assert.equal(batches.filter(o=>o.material.name===body).flatMap(splitParts).length, 3);
  assert.equal(batches.filter(o=>o.material.name===print).flatMap(splitParts).length, 4);
  const centre = mesh => mesh.localToWorld(splitParts(mesh)[0].bounds.getCenter(new Vector3()));
  const original = notices.map(([mesh]) => centre(mesh));
  const wallOriginal = batches.map(centre);
  hinge.rotation.y += .7;
  hinge.updateWorldMatrix(true, true);
  for (let i=0; i<notices.length; i++) assert.ok(centre(notices[i][0]).distanceTo(original[i]) > .1);
  for (let i=0; i<batches.length; i++) assert.ok(centre(batches[i]).distanceTo(wallOriginal[i]) < 1e-7);
});
