import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {PerspectiveCamera, Raycaster, Scene, ShaderLib, Vector3} from 'three';
import {createRoom305Light} from '../room-305-light.js';
import {loadMapScene} from '../tools/check_map_geometry.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url));
const map = JSON.parse(read('dist/room-305/school-map.json'));

test('missing room or fixtures never installs an invisible switch', () => {
  assert.equal(createRoom305Light(new Scene(), {}), null);
  assert.equal(createRoom305Light(new Scene(), map), null);
});

test('authored 305 rockers share a circuit and respect reach, aim and occlusion', async () => {
  const model = await loadMapScene(Buffer.concat([0,1].map(i => read('preview-assets/room-305/school.glb.part' + i))));
  model.updateMatrixWorld(true);
  const meshes = [];
  model.traverse(mesh => { if (mesh.isMesh) meshes.push(mesh); });
  const lamps = meshes.filter(mesh => mesh.material.name === 'nis305_fixture_unlit');
  assert.ok(lamps.some(mesh => mesh.count === 9));
  assert.ok(lamps.some(mesh => !mesh.isInstancedMesh), 'board strip');
  const wall = meshes.find(mesh => mesh.material.name === 'wall_305_plaster').material;
  wall.onBeforeCompile = shader => { shader.uniforms.bake = {value:1}; };
  const light = createRoom305Light(model, map);
  assert.ok(light);
  const camera = new PerspectiveCamera(), ray = new Raycaster();
  function hit(origin, direction, far) {
    ray.set(origin, direction);
    ray.far = far;
    return ray.intersectObjects(meshes, false)[0];
  }
  camera.position.set(37.62515,9.27,41.37282);
  for (const x of [36.77309,36.865]) {
    const target = new Vector3(x, 9.396, x + 5.36);
    camera.lookAt(target);
    const rocker = hit(camera.position, camera.getWorldDirection(new Vector3()), 1.8);
    assert.equal(rocker.object.material.name, 'skirt');
    assert.ok(rocker.point.distanceTo(target) < .01);
    assert.equal(light.aimed(camera, hit), true);
  }
  assert.equal(light.aimed(camera, () => ({distance:.4})), false, 'obstructed');
  camera.lookAt(37.413,9,42.773);
  assert.equal(light.aimed(camera, hit), false, 'adjacent door');
  for (const eye of [[36.1,9.27,42.9], [38.33,9.27,40.66], [37.62,5.2,41.37]]) {
    camera.position.fromArray(eye);
    camera.lookAt(light.position);
    assert.equal(light.aimed(camera, () => null), false, 'hallway, out of reach or downstairs');
  }

  const shader = {uniforms:{},fragmentShader:ShaderLib.standard.fragmentShader};
  wall.onBeforeCompile(shader);
  assert.equal(shader.uniforms.bake.value, 1, 'preserve previous material hook');
  assert.match(shader.fragmentShader, /if \(power305 > 0\.\)/);
  const version = wall.version;
  function check(on) {
    assert.equal(light.on, on);
    assert.equal(shader.uniforms.power305.value, Number(on));
    for (const mesh of lamps) assert.equal(mesh.material.emissiveIntensity > 0, on);
    assert.equal(wall.version, version, 'no recompilation on toggle');
  }
  check(false);
  const inside = new Vector3(37.62515,9.27,41.37282);
  assert.equal(light.unlitAt(inside), true);
  assert.equal(light.unlitAt(new Vector3(36.1,9.27,42.9)), false, 'hall stays powered inside the AABB');
  assert.equal(light.unlitAt(new Vector3(37.62515,5.2,41.37282)), false, 'different floor');
  light.toggle(); check(true);
  assert.equal(light.unlitAt(inside), false);
  light.toggle(); check(false);
  light.toggle(); light.reset(); check(false);
});
