import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Scene} from 'three';
import test from 'node:test';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {createLobbyMimic} from '../room-mimic.js';
import {createMimicActor} from '../mimic-actor.js';
import {poseAirborne} from '../room-snapshots.js';
import {createSchoolInteractions} from '../room-school.js';
import {loadMapCollision} from '../tools/check_map_geometry.js';
import {readSchoolInteractions, schoolInteractionsURL} from '../tools/school-map-cache.js';
import {readArenaNavigation, navigationURL} from '../arena-navigation.js';
import {createArenaRaycast} from '../hunt-arena.js';
test('a real school node hosts a visual-only replay on the bundled student rig', async () => {
  globalThis.self ??= globalThis;
  const map=JSON.parse(await readFile('dist/school-map.json','utf8'));
  const {hit,meshes}=await loadMapCollision(await readFile('dist/'+map.geometry.url),{extended:true});
  const arena=readArenaNavigation(JSON.parse(await readFile('dist/'+navigationURL(map),'utf8')),map,createArenaRaycast(meshes));
  const school=createSchoolInteractions(readSchoolInteractions(JSON.parse(await readFile('dist/'+schoolInteractionsURL(map),'utf8')),map),hit);
  const mimic=createLobbyMimic({arena,hit,visible:school.visible,covered:school.ownCover,random:()=>0});
  const base=arena.nodes[0].position;
  const witness={id:'05', socket:{}, pose:[...base,0]}, source={id:'fa',socket:{}};
  const candidates=arena.nodes.filter(({position:p})=>Math.abs(base.y-p.y)<.4&&p.distanceTo(base)>1.35&&p.distanceTo(base)<6);
  let chosen;
  for (const {position:p} of candidates) {
    source.pose=[...p,0];
    witness.pose[3]=Math.atan2(base.x-p.x,base.z-p.z);
    const room={game:{phase:'wait',caught:new Set()},players:new Map([[witness.id,witness],[source.id,source]])};
    mimic.tick(room,1000); mimic.observe(room,source,'wave',50000);
    const cue=mimic.view(room,witness,50000); if(!cue)continue;
    chosen={cue,from:witness.pose,source:source.pose}; break;
  }
  assert.ok(chosen,'No safe mimic anchor near actual school starting nodes');
  assert.ok(arena.contains(chosen.cue.pose[0], chosen.cue.pose[2], chosen.cue.pose[1]));
  // During migration v2 falls back to v1 on older checkouts.
  const bytes=await readFile('dist/characters/student-v2.glb').catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return readFile('dist/characters/student-v1.glb');
  });
  const gltf=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
  assert.ok(gltf.animations.some(a=>a.name==='wave'));
  const scene=new Scene(), replay=createMimicActor(scene,gltf);
  assert.equal(replay.sync(chosen.cue,50000,0),true);
  const actor=scene.children[0];
  const joints=[];
  actor.traverse(o=>{ if(o.isBone)joints.push(o); });
  assert.ok(joints.length,'Actual registered school skeleton');
  const readJoints=()=>joints.map(o=>[...o.position,...o.quaternion.toArray()]);
  const initial=readJoints();
  for(let n=1;n<=16;n++)replay.update(n*25,.025);
  assert.notDeepEqual(readJoints(),initial,'Real emote animation must change a rig bone');
  assert.equal(replay.update(2440,.025),true);
  assert.equal(scene.children.length,0);
  const [x, y, z, yaw] = chosen.source;
  const hopPlayer={id:'ad',socket:{}};
  const hopWitness={id:'06',socket:{},pose:chosen.from.slice()};
  const hopRoom={game:{phase:'wait',caught:new Set()},players:new Map([[hopWitness.id,hopWitness],[hopPlayer.id,hopPlayer]])};
  mimic.tick(hopRoom, 1000);
  for (const [at, height, body] of [[50000,0,0],[50120,.24,poseAirborne],[50240,.40,poseAirborne],[50360,0,0]]) {
    hopPlayer.pose = [x,y+height,z,yaw];
    hopPlayer.poseAt = at;
    hopPlayer.body = body;
    mimic.tick(hopRoom, at);
  }
  const hop = mimic.view(hopRoom, hopWitness, 50360);
  assert.equal(hop?.action, 'hop', 'school collision accepted a witnessed hop');
  assert.ok(arena.contains(hop.pose[0], hop.pose[2], hop.pose[1]));
  assert.equal(replay.sync(hop,50360,3000),true);
  const hopper=scene.children[0], hopJoints=[];
  hopper.traverse(o=>{ if(o.isBone)hopJoints.push(o); });
  const rotations=()=>hopJoints.map(o=>o.quaternion.toArray());
  const before=rotations();
  for(let n=1;n<=20;n++)replay.update(3000+n*26,.026);
  assert.ok(hopper.position.y > hop.pose[1]+.35);
  assert.notDeepEqual(rotations(),before,'jump clip must pose the bundled student skeleton');
  replay.update(5450,.026);
  assert.equal(scene.children.length,0);
});
