// Offline estimate for authored spawn views, not FPS or wall occlusion.
// Run from any directory: node tools/measure-map-render-budget.mjs … optionally FOV/aspect.
import {readFile} from 'node:fs/promises';
import {Frustum, Matrix4, PerspectiveCamera, Sphere, Vector3} from 'three';
import {installDoors} from '../doors.js';
import {loadMapScene} from './check_map_geometry.js';

const [fov = 72, aspect = 16 / 9] = process.argv.slice(2).map(Number);
if (!(fov > 0 && fov < 180 && aspect > 0 && Number.isFinite(aspect))) throw new Error('Expected FOV (0..180) and positive aspect');
const manifestURL = new URL('../dist/school-map.json', import.meta.url);
const map = JSON.parse(await readFile(manifestURL));
const scene = await loadMapScene(await readFile(new URL(map.geometry.url, manifestURL)));
installDoors(scene, {extended: true});
scene.updateMatrixWorld(true);
const camera = new PerspectiveCamera(fov, aspect, .1, 350);
const frustum = new Frustum(), matrix = new Matrix4(), sphere = new Sphere();
const meshes = [], materials = new Set();

scene.traverseVisible(mesh => {
  if (!mesh.isMesh || !camera.layers.test(mesh.layers)) return;
  const {geometry, material} = mesh;
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  if (mesh.isInstancedMesh && !mesh.boundingSphere) mesh.computeBoundingSphere();
  const length = geometry.index?.count ?? geometry.attributes.position.count;
  const start = geometry.drawRange.start, end = Math.min(length, start + geometry.drawRange.count);
  const groups = Array.isArray(material) ? geometry.groups.map(group => ({...group, material: material[group.materialIndex]}))
    : [{start, count: end - start, material}];
  const visible = groups.filter(group => group.material?.visible).map(group => ({
    name: group.material.name,
    triangles: Math.floor(Math.max(0, Math.min(end, group.start + group.count) - Math.max(start, group.start)) / 3),
  })).filter(group => group.triangles);
  for (const group of visible) materials.add(group.name);
  meshes.push({mesh, draws: visible.length, triangles: visible.reduce((sum, group) => sum + group.triangles, 0)});
});

const views = map.spawns.map(spawn => {
  camera.position.fromArray(spawn.position);
  camera.lookAt(new Vector3().fromArray(spawn.direction).add(camera.position));
  camera.updateMatrixWorld(true);
  frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  let draws = 0, triangles = 0, perInstanceFrustumTriangleCeiling = 0;
  for (const entry of meshes) {
    const {mesh} = entry;
    if (mesh.frustumCulled && !frustum.intersectsObject(mesh)) continue;
    draws += entry.draws;
    triangles += entry.triangles * (mesh.count ?? 1);
    if (!mesh.isInstancedMesh) continue;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      matrix.premultiply(mesh.matrixWorld);
      if (!frustum.intersectsSphere(sphere.copy(mesh.geometry.boundingSphere).applyMatrix4(matrix))) {
        perInstanceFrustumTriangleCeiling += entry.triangles;
      }
    }
  }
  return {spawn: spawn.id, draws, triangles, perInstanceFrustumTriangleCeiling};
});
console.log(JSON.stringify({
  estimate: 'map-only render submissions before shader passes, wall occlusion and runtime elements',
  geometryHash: map.geometry.sha256, fov, aspect,
  source: {meshes: meshes.length, instancedMeshes: meshes.filter(x => x.mesh.isInstancedMesh).length,
    materialNames: materials.size, triangles: meshes.reduce((sum, x) => sum + x.triangles * (x.mesh.count ?? 1), 0)},
  views,
}, null, 2));
