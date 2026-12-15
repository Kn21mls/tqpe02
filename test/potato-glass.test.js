import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, DoubleSide, InstancedMesh, Mesh, MeshPhysicalMaterial, Raycaster, Vector3} from 'three';
import {createPotatoGlass, potatoGlassRequested, usePotatoGlass} from '../potato-glass.js';
import {profiledMapGeometry} from '../map-render-ranges.js';
import {loadMapScene, readPackedMapJSON} from '../tools/check_map_geometry.js';
import {installDoors} from '../doors.js';

const glass = '55 · Стекло';
const patterned = 'V54 • Рифлёное стекло двери';
const satin = 'Молочный пластик · сатин';
function fixture() {
  const sources = [
    new MeshPhysicalMaterial({name: glass, transmission: 1, side: DoubleSide, color: 0xe0f0fa}),
    new MeshPhysicalMaterial({name: patterned, transmission: .66, side: DoubleSide, color: 0x849ca0}),
    new MeshPhysicalMaterial({name: satin, transmission: .86, side: DoubleSide, color: 0xedf6ee}),
  ];
  const geometry = new BoxGeometry();
  const meshes = sources.map(m => new Mesh(geometry, m));
  meshes.push(new InstancedMesh(geometry, sources[0], 2), new Mesh(geometry, sources[2]));
  return {sources, geometry, meshes};
}

test('light panes require an explicit opt-in and exact complete materials', () => {
  assert.equal(potatoGlassRequested('?perf=1&potatoGlass=light'), true);
  assert.equal(potatoGlassRequested('?perf=1'), false);
  assert.equal(potatoGlassRequested('?potatoGlass=original'), false);
  assert.equal(usePotatoGlass('potato', true, false), true);
  assert.equal(usePotatoGlass('potato', true, true), false, 'online Free Play keeps authored visibility');
  assert.equal(usePotatoGlass('potato', false, false), false, 'solo Hunt keeps authored visibility');
  assert.equal(usePotatoGlass('high', true, false), false);
  const {meshes, geometry, sources} = fixture();
  assert.equal(createPotatoGlass(meshes.slice(1)), null, 'changed node count fails closed');
  const extra = new Mesh(geometry, new MeshPhysicalMaterial({name:'unverified', transmission:.1}));
  assert.equal(createPotatoGlass([...meshes, extra]), null, 'unknown transmissive material fails closed');
  assert.equal(createPotatoGlass([...meshes, new Mesh(geometry, [sources[0]])]), null, 'ambiguous material groups fail closed');
  sources[0].transmission = .90;
  assert.equal(createPotatoGlass(meshes), null, 'unexpected material physics fails closed');
});

test('light panes use the same diffuse and baked tint, retain ray hits, and restore author materials', () => {
  const {meshes, geometry, sources} = fixture();
  const original = meshes.map(m => m.material);
  const opaque = new Mesh(geometry, new MeshPhysicalMaterial({name:'unrelated'}));
  const custom = () => {};
  sources[0].onBeforeCompile = custom;
  sources[0].customProgramCacheKey = () => 'baked floor lights';
  const control = createPotatoGlass([...meshes, opaque]);
  assert.ok(control);
  const ray = new Raycaster(new Vector3(0, 0, 2), new Vector3(0, 0, -1));
  const before = ray.intersectObject(meshes[0]).map(hit => hit.distance);
  assert.ok(before.length);
  control.begin();
  try {
    assert.equal(meshes[0].material, meshes[3].material, 'instanced mesh shares the same clone');
    for (const [i, mesh] of meshes.entries()) {
      const m = mesh.material;
      assert.equal(mesh.geometry, geometry);
      assert.equal(m.name, original[i].name);
      assert.equal(m.side, original[i].side);
      assert.deepEqual(m.color.toArray(), original[i].color.toArray());
      assert.equal(m.transmission, 0);
      assert.equal(m.transparent, true);
      assert.equal(m.depthWrite, false);
      assert.equal(m.forceSinglePass, true);
      assert.ok(m.opacity > 0 && m.opacity < 1);
      assert.ok(original[i].transmission > 0, 'authored optical material stays intact');
    }
    assert.equal(meshes[0].material.onBeforeCompile, custom);
    assert.equal(meshes[0].material.customProgramCacheKey(), 'baked floor lights');
    assert.deepEqual(ray.intersectObject(meshes[0]).map(hit => hit.distance), before);
    assert.equal(opaque.material.transmission, 0);
  } finally {
    control.end();
  }
  for (const [i, mesh] of meshes.entries()) assert.equal(mesh.material, original[i]);
});

for (const [dir, pinned] of [
  ['../dist/', profiledMapGeometry],
  ['../dist/room-305/', 'dd9b24c8d628e0aac8775b1f3d6ed13881e957d46869c39babedc2abccd8f5da'],
]) test('verified pane set matches the authored glass in ' + dir, async () => {
  const map = JSON.parse(readFileSync(new URL(dir + 'school-map.json', import.meta.url)));
  // New authored map stays on the original materials; this gate describes only
  // the explicitly supported old geometry.
  if (map.geometry.sha256 !== pinned) return;
  const bytes = dir.includes('room-305')
    ? Buffer.concat([0,1].map(i => readFileSync(new URL('../preview-assets/room-305/school.glb.part' + i, import.meta.url))))
    : readFileSync(new URL(dir + map.geometry.url, import.meta.url));
  const packed = readPackedMapJSON(bytes);
  const optical = new Map(packed.materials.flatMap(m => {
    const transmission = m.extensions?.KHR_materials_transmission?.transmissionFactor;
    return transmission ? [[m.name, new MeshPhysicalMaterial({name: m.name, transmission})]] : [];
  }));
  const scene = await loadMapScene(bytes); // textures stripped for offline Node
  const doors = installDoors(scene, {extended: true});
  const meshes = [];
  scene.traverse(m => {
    if (!m.isMesh) return;
    if (optical.has(m.material.name)) m.material = optical.get(m.material.name);
    meshes.push(m);
  });
  assert.ok(doors.size);
  const panes = createPotatoGlass(meshes);
  assert.ok(panes);
  panes.begin();
  assert.ok(meshes.every(m => !(m.material.transmission > 0)));
  panes.end();
  assert.equal(meshes.filter(m => m.material.transmission > 0).length, 5);
});


test('RC07 substitutes only the verified panes in non-High Free Play', () => {
  for (const preset of ['potato', 'low', 'adaptive', 'medium', 'high']) {
    assert.equal(usePotatoGlass(preset, true, false, true), preset !== 'high');
    assert.equal(usePotatoGlass(preset, false, false, true), false);
    assert.equal(usePotatoGlass(preset, true, true, true), false);
  }
});
