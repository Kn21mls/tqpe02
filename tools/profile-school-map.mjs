// Local offline phase profiler. Use after npm run build from the repository root.
// Timing is CPU-only: texture uploads, drawing, network and browser scheduling are absent.
import {readFile,readdir,stat} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {Camera, Mesh, Scene, Raycaster} from 'three';
import {acceleratedRaycast, computeBoundsTree} from 'three-mesh-bvh';
import {loadMapScene,loadMapCollision,readPackedMapJSON} from './check_map_geometry.js';
import {installDoors} from '../doors.js';
import {buildSchoolHuntArena, createArenaRaycast} from '../hunt-arena.js';
import {describeSchool} from './export_arena_collision.js';
import {scanSchoolProps} from '../school-props.js';
import {preparePhysics,createSchoolPhysics} from '../school-physics.js';
const map=JSON.parse(await readFile('dist/school-map.json'));
const bytes=await readFile('dist/'+map.geometry.url);
const json=readPackedMapJSON(bytes);
if (bytes.length !== map.geometry.bytes || createHash('sha256').update(bytes).digest('hex') !== map.geometry.sha256) {
  throw new Error('Packed map does not match its manifest');
}
const began=performance.now();
const timed=async (fn)=>{const before=performance.now(), value=await fn();return [value,performance.now()-before];};
const assets=[];
for(const dir of ['dist/_build','dist/characters']) for(const file of await readdir(dir,{recursive:true})) {
 const path=dir+'/'+file;
 if(!(await stat(path)).isFile())continue;
 const b=await readFile(path); assets.push({file:path,bytes:b.length,gzip6:gzipSync(b).length});
}
const print=obj=>console.log(JSON.stringify(obj));
print({map:map.geometry,actualSha:createHash('sha256').update(bytes).digest('hex'),
  mapJsonBytes:bytes.readUInt32LE(12),embeddedImageBytes:json.images.reduce((s,image)=>s+json.bufferViews[image.bufferView].byteLength,0),images:json.images.length,
  mapGzip2:gzipSync(bytes,{level:2}).length,assets:assets.toSorted((a,b)=>b.bytes-a.bytes)});
Mesh.prototype.raycast = acceleratedRaycast;
const [,rapierInit]=await timed(preparePhysics);
const [scene,decode]=await timed(()=>loadMapScene(bytes));
const [doors,install]=await timed(()=>installDoors(scene,{extended:true}));
scene.updateMatrixWorld(true);
const unique=new Set(),mesh=[];
scene.traverse(o=>{if(o.isMesh){unique.add(o.geometry);mesh.push(o);}});
const [,bvh]=await timed(()=>{for(const g of unique)g.boundsTree??=computeBoundsTree.call(g);});
const [{entries,pieceStats},props]=await timed(()=>scanSchoolProps(mesh));
const [serverScene,serverDecodeAndBvh]=await timed(()=>loadMapCollision(bytes,{extended:true}));
const [{arena},arenaBuild]=await timed(()=>buildSchoolHuntArena(map,createArenaRaycast(serverScene.meshes)));
const [serverInteractions,serverCatalogue]=await timed(()=>describeSchool(serverScene));
const camera=new Camera();
camera.position.fromArray(map.spawns[0].position); const world=new Scene(); world.add(scene,camera);
const ray=new Raycaster(); ray.firstHitOnly=true;
const hit=(o,d,f)=>{ray.set(o,d);ray.far=f;return ray.intersectObjects(mesh,false)[0];};
const [physics,physicsConstructor]=await timed(()=>createSchoolPhysics({scene:world,meshes:mesh,doors,camera,hit,activities:false}));
const updates=[];
let firstCellUpdate = null;
let totals;
for(let i=0;i<200;i++){
  const [,step]=await timed(()=>physics.update(1/60,1.6,false));
  updates.push(step);
  totals=physics.stats();
  if(firstCellUpdate === null && totals.cells > 0) firstCellUpdate = i + 1;
}
const max=Math.max(...updates); const ordered=updates.toSorted((a,b)=>a-b); const p=(n)=>ordered[Math.ceil(n*ordered.length)-1];
print({startupMs:{decode,install,bvh,props,rapierInit,physicsConstructor,serverDecodeAndBvh,arenaBuild,serverCatalogue},
 counts:{meshes:mesh.length,geometries:unique.size,instances:mesh.filter(o=>o.isInstancedMesh).reduce((s,o)=>s+o.count,0),
  props:entries.length,pieceStats,arenaNodes:arena.nodes.length,serverCovers:serverInteractions.covers.length,serverDoors:serverInteractions.doors.length},
 updates:{count:updates.length,firstCellUpdate,p50Ms:p(.5),p95Ms:p(.95),maxMs:max,stats:totals},
 elapsedMs:performance.now()-began});
physics.dispose();
