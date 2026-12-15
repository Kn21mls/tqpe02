import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {groundContactMaterial, groundStepSurface} from '../school-audio.js';
import {readPackedMapJSON} from '../tools/check_map_geometry.js';

test('both school exports distinguish the F3 linoleum without changing other floors or the monitor', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url));
  const legacy = JSON.parse(read('dist/school-map.json'));
  const rc07 = Buffer.concat([0, 1].map(i => read('preview-assets/room-305/school.glb.part' + i)));
  for (const bytes of [read('dist/' + legacy.geometry.url), rc07]) {
    const {materials, meshes} = readPackedMapJSON(bytes);
    const used = new Set(meshes.flatMap(mesh => mesh.primitives.map(p => p.material)));
    for (const [name, surface] of [['f3_lino_light', 'lino'], ['f3_tile_blue', 'hard'], ['granite_tile_light', 'hard']]) {
      const index = materials.findIndex(m => m.name === name);
      assert.ok(index >= 0 && used.has(index), name + ' must be in use on the map');
      const floor = groundContactMaterial({object: {material: materials}, face: {materialIndex: index}});
      assert.equal(groundStepSurface(floor), surface);
      assert.equal(groundStepSurface(floor, true), 'monitor');
    }
  }
  assert.equal(groundStepSurface('f3_lino_light_trim'), 'hard');
  assert.equal(groundStepSurface(undefined), 'hard');
});
