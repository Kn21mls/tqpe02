import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {Vector3} from 'three';
import {addClassroomEvening, physicsClassroomFootprint} from '../classroom-evening.js';
import {loadMapScene} from '../tools/check_map_geometry.js';

test('the evening treatment matches the current classroom area without selecting the corridor diffusers', async () => {
  const map = JSON.parse(readFileSync(new URL('../dist/room-305/school-map.json', import.meta.url)));
  const school = Buffer.concat([0, 1].map(i =>
    readFileSync(new URL('../preview-assets/room-305/school.glb.part' + i, import.meta.url))));
  assert.equal(createHash('sha256').update(school).digest('hex'), map.geometry.sha256);
  const scene = await loadMapScene(school);
  const p = new Vector3();
  let own = 0, other = 0, corridor = 0;
  scene.updateMatrixWorld(true);
  scene.traverse(mesh => {
    if (!mesh.isMesh || mesh.isInstancedMesh) return;
    const name = mesh.material?.name;
    if (name !== 'fluor_tube' && name !== 'kz_led_panel_600_off') return;
    const positions = mesh.geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      p.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
      if (name === 'fluor_tube' && p.y > 6.74 && p.y < 6.85) {
        if (physicsClassroomFootprint(p.x, p.z)) own++;
        else other++;
      }
      if (name === 'kz_led_panel_600_off' && Math.abs(p.x - p.z + 6.36) < .8 && p.y > 6.52 && p.y < 6.65) {
        corridor++;
        assert.equal(physicsClassroomFootprint(p.x, p.z), false);
      }
    }
  });
  assert.ok(own > 12, 'real classroom diffuser vertices were found');
  assert.ok(other > 12, 'the same material outside the classroom is not broadly disabled');
  assert.ok(corridor > 4, 'confirmed corridor panels stay out of the mask');
  for (const spawn of map.spawns) {
    const [x, , z] = spawn.position;
    assert.equal(physicsClassroomFootprint(x, z), spawn.id === 'physics-room', spawn.id);
  }
});

test('baked, emitted and reflected light can share one shader helper', () => {
  const shader = {fragmentShader: '#include <aomap_fragment>'};
  addClassroomEvening(shader);
  addClassroomEvening(shader);
  assert.equal(shader.fragmentShader.match(/float eveningPhysicsFootprint\(/g).length, 1);
  assert.equal(shader.fragmentShader.match(/float eveningPhysicsRoom\(/g).length, 1);
  assert.ok(shader.fragmentShader.includes('#include <aomap_fragment>'));
});
