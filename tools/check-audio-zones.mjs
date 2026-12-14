// Optional packaged school survey; no rendering, network access or world changes.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Mesh, Raycaster, Vector3} from 'three';
import {acceleratedRaycast} from 'three-mesh-bvh';
import {loadMapCollision} from './check_map_geometry.js';
import {createNearestHit} from '../nearest-hit.js';
import {schoolAcousticZone} from '../audio-zones.js';

const digest = 'd61c2ff1fe8ce791fad3e165a74e39bf0a0a3c1cb1df8f81c4e3c0f63e8d0e66';
const dist = new URL('../dist/', import.meta.url);
const map = JSON.parse(readFileSync(new URL('school-map.json', dist), 'utf8'));
if (map.geometry.sha256 !== digest) throw new Error('Survey coordinates require the original school GLB');
const bytes = readFileSync(new URL(map.geometry.url, dist));
assert.equal(createHash('sha256').update(bytes).digest('hex'), digest);
Mesh.prototype.raycast = acceleratedRaycast;
const {sourceMeshes} = await loadMapCollision(bytes, {extended: true});
const ray = new Raycaster();
ray.firstHitOnly = true;
const hit = createNearestHit(ray, sourceMeshes);
const direction = [[1,0,0], [-1,0,0], [0,0,1], [0,0,-1]].map(values => new Vector3(...values));
const entries = [
  ['atrium', map.spawns.find(({id}) => id === 'atrium').position, 'atrium'],
  ['ground-atrium', map.spawns.find(({id}) => id === 'ground-floor').position, 'atrium'],
  ['corridor', [71.35,5.19,30.45], 'corridor'],
  ['classroom', [82,5.18,33], 'room'],
  ['physics-room', map.spawns.find(({id}) => id === 'physics-room').position, 'room'],
  ['stairs-landing', [84.34,5.18,33.64], 'stairs'],
  ['gym-centre', [17.75,1.62,83], 'gym'],
  ['gym-blue', [7.18390625,1.628,85.4453125], 'gym'],
  ['gym-white-over-blue', [7.00390625,1.628,85.4453125], 'gym'],
  ['gym-raised-white', [4.06315,4.34941,82.67969], 'open'],
  ['outside-school', [-30,2,-20], 'open'],
];
const samples = [];
for (const [name, coordinates, expect] of entries) {
  const position = new Vector3(...coordinates);
  let rays = 0;
  const zone = schoolAcousticZone(position, 1.62, (...args) => { rays++; return hit(...args); });
  const original = direction.filter(vec => hit(position, vec, 3.8)).length >= 3 ? 'enclosed' : 'open';
  assert.equal(zone, expect, name);
  assert.ok(rays <= 6);
  samples.push({name, zone, original, rays});
}
let timing;
if (process.argv.includes('--timing')) {
  const points = entries.map(([, point]) => new Vector3(...point));
  const before = p => direction.filter(vec => hit(p, vec, 3.8)).length;
  const after = p => schoolAcousticZone(p, 1.62, hit);
  for (let i = 0; i < 6; ++i) for (const point of points) { before(point); after(point); }
  const durations = {original: [], profiled: []};
  for (let i = 0; i < 36; ++i) {
    for (const [name, sample] of i % 2 ? [['profiled', after], ['original', before]]
      : [['original', before], ['profiled', after]]) {
      for (const point of points) {
        const start = performance.now();
        sample(point);
        durations[name].push(performance.now() - start);
      }
    }
  }
  timing = Object.fromEntries(Object.entries(durations).map(([name, values]) => {
    values.sort((a,b) => a-b);
    return [name, {samples: values.length, medianMs: values[Math.floor(values.length*.5)],
      p95Ms: values[Math.floor(values.length*.95)]}];
  }));
}
console.log(JSON.stringify({digest, samples, timing}, null, 2));
