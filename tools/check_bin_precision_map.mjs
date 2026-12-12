// Optional map-backed acceptance, not a rendered browser test.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PerspectiveCamera, Scene, Vector3} from 'three';
import {loadMapCollision} from './check_map_geometry.js';
import {createSchoolPhysics, preparePhysics} from '../school-physics.js';
import {createLocalAchievements} from '../local-achievements.js';

const map=JSON.parse(await readFile('dist/school-map.json','utf8'));
const {hit,doors,sourceMeshes}=await loadMapCollision(await readFile('dist/'+map.geometry.url));
const down=new Vector3(0,-1,0), scene=new Scene(), camera=new PerspectiveCamera();
const spawn=map.spawns.find(s=>s.id===map.defaultSpawnId);
const floor=hit(camera.position.fromArray(spawn.position),down,2.5);
assert.ok(floor,'default spawn stands on the school floor');
camera.position.copy(floor.point).y+=1.62;
camera.lookAt(camera.position.clone().add(new Vector3(...spawn.direction)));
camera.updateMatrixWorld(true);
const earned=createLocalAchievements({storage:()=>null}), events=[], normal=[];
await preparePhysics();
const sandbox=createSchoolPhysics({scene,meshes:sourceMeshes,doors,camera,hit,
  onBin:count=>normal.push(count),
  onBinPrecision:distance=>{events.push(distance); earned.observeBinPrecision(distance);},
});
try {
  const shell=scene.children.find(n=>n.geometry?.type==='CylinderGeometry' && n.geometry.parameters.openEnded);
  assert.ok(shell,'existing bin at default spawn');
  const centre=shell.position, from=centre.clone().add(new Vector3(2.5,1.39,0));
  const under=hit(from,down,1.8);
  assert.ok(under && Math.abs(under.point.y+.23-centre.y)<.05,'standing shot uses the same clear map floor');
  camera.position.copy(from);
  camera.lookAt(centre.clone().add(new Vector3(0,.96,.16)));
  camera.updateMatrixWorld(true);
  assert.equal(sandbox.equip('paper'),true);
  assert.equal(sandbox.charge(0),true);
  sandbox.throw(800);
  for(let i=0;i<180;i++) sandbox.update(1/60,1.62);
  assert.deepEqual(events,[2.5]);
  assert.deepEqual(normal,[1]);
  assert.equal(earned.snapshot().xp,25);
  assert.equal(earned.snapshot().featuredTitle.id,'paper-sharpshooter');
  console.log('Map %s / %s: 2.50 m clean paper shot; normal bin +1; both local tiers and title earned.',map.version,spawn.id);
} finally {
  sandbox.dispose();
}
