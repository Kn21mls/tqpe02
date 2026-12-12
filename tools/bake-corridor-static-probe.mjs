import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {Box3, DoubleSide, Raycaster, Sphere, Vector3} from 'three';
import {loadMapCollision} from './check_map_geometry.js';
import {lightLabMap} from '../school-light-lab.js';
import {corridorStaticSize as n, corridorStaticRange as range, corridorStaticSources as sources, corridorStaticSlope as slope, lockerStaticSources} from '../corridor-static-probe-params.js';

const map = await readFile(new URL('../dist/maps/school-d61c2ff1fe8ce791.glb', import.meta.url));
if (createHash('sha256').update(map).digest('hex') !== lightLabMap) throw new Error('Unexpected GLB hash');
const {meshes} = await loadMapCollision(map, {extended:true});
// Only architecture. Doors, glass, movable props, player models and fixtures
// are not blockers. A baked depth must never leave a movable object's ghost.
const architecture = /^(wall_int|wall_class|wall_hall_greyblue|wall_stair|column_white_plaster|column_nis_grey|floor_f[12]|skirting|brick_nis_yellow|granite|granite_tile_dark|window_frame)$/;
const ray = new Raycaster();
ray.firstHitOnly = true;
ray.near = .08;
ray.far = range;
const trace = new Vector3(), start = new Vector3(), box = new Box3();
const locker = process.argv.includes("--locker");
const channels = locker ? 4 : 2;
const bytes = Buffer.alloc(n*n*channels,255);
for (const [c, location] of (locker ? lockerStaticSources : sources).entries()) {
  start.fromArray(location);
  const sphere = new Sphere(start, range);
  const nearby = meshes.filter(mesh => {
    if (!architecture.test(mesh.material.name)) return false;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    if (!sphere.intersectsBox(box.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld))) return false;
    mesh.material.side = DoubleSide;
    return true;
  });
  let hits = 0;
  for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
    trace.set(((x+.5)/n*2-1)*slope, -1, ((y+.5)/n*2-1)*slope).normalize();
    ray.set(start, trace);
    const hit = ray.intersectObjects(nearby,false)[0];
    if (hit) hits++;
    bytes[channels*(y*n+x)+c] = Math.min(255,Math.round(255*(hit?.distance ?? range)/range));
  }
  console.info('Fixture', c, nearby.length, 'static meshes,', hits, 'of', n*n, 'rays hit');
  if (hits < n*n*.15) throw new Error('Insufficient static coverage');
}
const output = new URL(locker ? '../dist/locker-static-depth-v1.bin' : '../dist/corridor-static-depth-v1.bin',import.meta.url);
if (process.argv.includes('--check')) {
  if (!bytes.equals(await readFile(output))) throw new Error('Baked depth is stale');
} else await writeFile(output,bytes);
