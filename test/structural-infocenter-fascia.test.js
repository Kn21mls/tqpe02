import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {Vector3,Raycaster} from 'three';
import {loadMapScene} from '../tools/check_map_geometry.js';
import {closeInfoCenterFascia} from '../structural-infocenter-fascia.js';

test('local RC07 closes the two InfoCenter fascia arms without a cap over the atrium',async()=>{
  const raw=Buffer.concat(await Promise.all([0,1].map(i=>readFile(new URL('../preview-assets/room-305/school.glb.part'+i,import.meta.url)))));
  const scene=await loadMapScene(raw);
  scene.updateMatrixWorld(true);
  const meshes=[];scene.traverse(o=>{if(o.isMesh)meshes.push(o);});
  const walked=new Vector3(70.9,5.99,84.2);
  const seen=(x,y,z,children=meshes,origin=walked) => new Raycaster(origin,
    new Vector3(x,y,z).sub(origin).normalize(),0,7).intersectObjects(children,false)[0];
  assert.equal(seen(68.98,8.35,88.78),undefined,'baseline leak must be reproducible');
  assert.equal(closeInfoCenterFascia(scene),true);
  assert.equal(closeInfoCenterFascia(scene),true);
  const trim=scene.getObjectByName('Local RC07 · existing InfoCenter ceiling returns').children;
  assert.equal(trim.length,2);
  assert.ok(trim.every(o=>meshes.some(p=>p.material===o.material)));
  for(const x of [68.79,68.98,69.15])for(const y of [8.14,8.35,8.58]) {
    assert.match(seen(x,y,88.78,[...meshes,...trim])?.object.name??'',/^InfoCenter · side return$/);
  }
  const side=new Vector3(71,8.25,90.0);
  assert.match(seen(69.42,8.25,90,trim,side)?.object.name??'',/^InfoCenter · inner return$/);
  for (const y of [6.70,6.83,6.97,7.05]) {
    const origin=new Vector3(70.9,y,89.92);
    assert.match(seen(69.40,y,89.92,trim,origin)?.object.name??'',/^InfoCenter · inner return$/);
  }
  assert.equal(seen(68.7,5.9,91,trim),undefined,'walking corridor must stay unblocked');
  assert.equal(seen(70.3,9.4,89.4,trim),undefined,'do not add a cap over the courtyard');
});
