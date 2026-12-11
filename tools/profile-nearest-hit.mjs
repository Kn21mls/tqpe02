// Node CPU-only comparison over the shipped map; this does not measure browser FPS.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Mesh, Raycaster, Vector3} from 'three';
import {acceleratedRaycast} from 'three-mesh-bvh';
import {loadMapCollision} from './check_map_geometry.js';
import {createNearestHit} from '../nearest-hit.js';

const dist = new URL('../dist/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('school-map.json', dist)));
Mesh.prototype.raycast = acceleratedRaycast;
const {sourceMeshes: meshes} = await loadMapCollision(await readFile(new URL(manifest.geometry.url, dist)), {extended: true});
const stockRay = new Raycaster(), nearestRay = new Raycaster();
stockRay.firstHitOnly = nearestRay.firstHitOnly = true;
function stock(position, direction, far) {
  stockRay.set(position, direction);
  stockRay.far = far;
  return stockRay.intersectObjects(meshes, false)[0];
}
const optimized = createNearestHit(nearestRay, meshes);
const queries = [];
let random = 0x949821ff;
function unit() {
  random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
  return random / 2 ** 32;
}
for (let i = 0; i < 900; i++) {
  const spawn = manifest.spawns[i % manifest.spawns.length];
  const position = new Vector3().fromArray(spawn.position);
  position.x += (unit() - .5) * 8;
  position.z += (unit() - .5) * 8;
  const yaw = unit() * 2 * Math.PI;
  switch (i % 5) {
    case 0: queries.push([position, new Vector3(0, -1, 0), 2.5]); break;
    case 1: queries.push([position, new Vector3(0, 1, 0), 1.58]); break;
    case 2: queries.push([position, new Vector3(Math.sin(yaw), unit() - .5, Math.cos(yaw)).normalize(), 1.9]); break;
    case 3: queries.push([position, new Vector3(Math.sin(yaw), 0, Math.cos(yaw)), .42]); break;
    case 4: queries.push([position, new Vector3(Math.sin(yaw), .03, Math.cos(yaw)).normalize(), 18]); break;
  }
}
let hitCount = 0, candidates = 0;
const originalIntersect = nearestRay.intersectObjects;
nearestRay.intersectObjects = function (objects, ...rest) {
  candidates += objects.length;
  return originalIntersect.call(this, objects, ...rest);
};
for (const q of queries) {
  const a = stock(...q), b = optimized(...q);
  assert.equal(Boolean(a), Boolean(b));
  if (!a) continue;
  hitCount++;
  assert.equal(b.object, a.object);
  assert.equal(b.distance, a.distance);
  assert.equal(b.faceIndex, a.faceIndex);
  assert.equal(b.instanceId, a.instanceId);
  assert.deepEqual(b.point.toArray(), a.point.toArray());
}
nearestRay.intersectObjects = originalIntersect;
function measure(hit, runs) {
  const start = performance.now(), before = process.cpuUsage();
  for (let i = 0; i < runs; i++) for (const q of queries) hit(...q);
  const cpu = process.cpuUsage(before);
  return {wallMs: performance.now() - start, cpuMs: (cpu.user + cpu.system) / 1000};
}
const baseline = [], candidate = [];
measure(stock, 2);
measure(optimized, 2);
for (let i = 0; i < 9; i++) {
  if (i % 2) {
    candidate.push(measure(optimized, 2));
    baseline.push(measure(stock, 2));
  } else {
    baseline.push(measure(stock, 2));
    candidate.push(measure(optimized, 2));
  }
}
const median = samples => [...samples].sort((a, b) => a - b)[samples.length >> 1];
console.log(JSON.stringify({map: manifest.version, queries: queries.length, hits: hitCount, meshes: meshes.length,
  baselineCandidates: meshes.length * queries.length, candidateCandidates: candidates,
  perBatch: 2 * queries.length, baseline, candidate,
  baselineMedianWall: median(baseline.map(x => x.wallMs)), candidateMedianWall: median(candidate.map(x => x.wallMs)),
  baselineMedianCpu: median(baseline.map(x => x.cpuMs)), candidateMedianCpu: median(candidate.map(x => x.cpuMs))}, null, 2));
