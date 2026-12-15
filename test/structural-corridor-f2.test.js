import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {Raycaster,Vector3} from 'three';
import {loadMapScene} from '../tools/check_map_geometry.js';
import {clearF2CorridorBlocker} from '../structural-corridor-f2.js';

test('RC07 local review clears four obstructing F2 stations and leaves every other batch alone',async()=>{
  const base=Buffer.concat(await Promise.all([0,1].map(i=>readFile(new URL('../preview-assets/room-305/school.glb.part'+i,import.meta.url)))));
  const scene=await loadMapScene(base);
  scene.updateMatrixWorld(true);
  const parts=[];
  scene.traverse(o=>{if(o.isMesh)parts.push([o,o.geometry,o.geometry.index?.count,o.material,o.matrixWorld.clone()]);});
  const furniture=scene.getObjectByName('mesh_9_49');
  const line=(z)=>new Raycaster(new Vector3(68.96,5.07,z),new Vector3(1,0,0),0,1.04).intersectObject(furniture,false);
  const zHits=[80.45,81.92,83.32,84.80], preserved=[78.98,86.3];
  for(const z of [...zHits,...preserved])assert.ok(line(z).length>0,'initial table missing at '+z);
  assert.equal(clearF2CorridorBlocker(scene),true);
  const changes=parts.filter(([o,g])=>o.geometry!==g);
  assert.equal(changes.length,6);
  assert.equal(changes.reduce((sum,[o,,n])=>sum+n-o.geometry.index.count,0)/3,5312);
  for(const [o,,,m,t] of parts){assert.equal(o.material,m);assert.ok(o.matrixWorld.equals(t));}
  for(const z of zHits)assert.equal(line(z).length,0,'threshold still blocked at '+z);
  for(const z of preserved)assert.ok(line(z).length>0,'unrelated table removed at '+z);
  assert.equal(clearF2CorridorBlocker(scene),true);
});
