import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {BoxGeometry, Group, Mesh, MeshStandardMaterial} from 'three';
import {finishStudent} from '../student-finish.js';
import {createUnknownStudent} from '../unknown-student.js';

test('both game entry points ship the same authored noir asset and NIS uniform', () => {
  const file = 'characters/unknown-student-noir-v1.glb';
  const asset = readFileSync('dist/' + file);
  assert.deepEqual(readFileSync('dist/room-305/' + file), asset);
  assert.equal(asset.toString('ascii', 0, 4), 'glTF');
  const json = JSON.parse(asset.subarray(20, 20 + asset.readUInt32LE(12)));
  for (const label of ['NIS • navy and wine silk', 'NIS • embroidered cloth']) {
    assert.ok(json.materials.find(item => item.name === label)?.pbrMetallicRoughness.baseColorTexture);
  }
});

test('noir on-screen accounting keeps the original tie material', () => {
  const parent = new Group(), root = new Group();
  const material = new MeshStandardMaterial({name: 'NIS • navy and wine silk'});
  const mesh = new Mesh(new BoxGeometry(), material);
  root.add(mesh);
  const presence = createUnknownStudent(parent, {root}, () => null, {authored: true, confirmDraw: true});
  root.visible = true;
  mesh.onAfterRender(null, null, null, null, new MeshStandardMaterial());
  assert.equal(presence.submitted, false);
  mesh.onAfterRender(null, null, null, null, material);
  assert.equal(presence.submitted, true);
  assert.equal(mesh.material, material);
  presence.dispose();
});

test('regular student finish recolors only the tie', () => {
  for (const name of ['tie', 'jacket', 'NIS • navy and wine silk']) {
    const material = new MeshStandardMaterial({name});
    finishStudent(material);
    const shader = {fragmentShader: '#include <color_fragment>\n#include <emissivemap_fragment>'};
    material.onBeforeCompile(shader);
    assert.equal(shader.fragmentShader.includes('tieChroma'), name === 'tie');
  }
});
