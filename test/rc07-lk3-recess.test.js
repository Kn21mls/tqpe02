import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {Raycaster, Vector3} from 'three';
import {DoorSwings, installDoors, pairedRoomLeaf} from '../doors.js';
import {lk3Frame, lk3RecessDepth, recessLk3Entrance} from '../lk3-recess.js';
import {loadMapScene} from '../tools/check_map_geometry.js';

test('LK3 recess moves existing doors and adjacent facade, keeps the panel fixed and the open route clear',async()=>{
  const bytes=Buffer.concat([0,1].map(i=>readFileSync(new URL('../preview-assets/room-305/school.glb.part'+i,import.meta.url))));
  const scene=await loadMapScene(bytes);
  const doors=installDoors(scene,{extended:true,room305:true});
  const pair=[...new Set(doors.values())].filter(pairedRoomLeaf);
  assert.equal(pair.length,2);
  const f=lk3Frame(scene); assert.ok(f);
  const {origin,across,inward}=f;
  const world=(u,h,d)=>origin.clone().addScaledVector(across,u).addScaledVector(inward,d).add(new Vector3(0,h,0));
  const depth=point=>point.clone().sub(origin).dot(inward);
  const cast=(u,h,d,len)=>{
    const meshes=scene.getObjectsByProperty('isMesh',true).filter(x=>!x.isInstancedMesh);
    const ray=new Raycaster(world(u,h,d),inward,0,len);
    return ray.intersectObjects(meshes,false)[0];
  };
  const closed=[-4.30,-3.74,-3.34,-2.82,-2.42,-1.65].map(u=>cast(u,-.42,-.65,2));
  assert.ok(closed.every(Boolean));
  const prior=pair.map(h=>h.getWorldPosition(new Vector3()));
  assert.equal(recessLk3Entrance(scene,doors),true);
  assert.equal(recessLk3Entrance(scene,doors),false);
  const monitor=scene.getObjectByName('RC07 LK3 wall monitor screen');
  const returnWall=scene.getObjectByName('RC07 LK3 panel return');
  assert.ok(monitor&&returnWall);
  monitor.geometry.computeBoundingBox(); returnWall.geometry.computeBoundingBox();
  const centre=monitor.geometry.boundingBox.getCenter(new Vector3()).sub(origin);
  assert.ok(centre.dot(across)<-2.10 && centre.y>.72 && centre.dot(inward)>.31 && centre.dot(inward)<.55);
  const mountDepth=centre.dot(inward);
  const side=new Raycaster(world(-2.70,centre.y,mountDepth),across,1e-5,1.2);
  assert.equal(side.intersectObjects([returnWall,monitor],false)[0].object,monitor);
  const maxDoorY=Math.max(...pair.map(leaf=>leaf.localToWorld(new Vector3(0,leaf.userData.leafBounds.max.y,0)).y));
  for(const name of ['wall monitor bracket','wall monitor case','wall monitor screen']){
    const part=scene.getObjectByName('RC07 LK3 '+name);
    part.geometry.computeBoundingBox();
    assert.ok(part.geometry.boundingBox.min.y>maxDoorY+.035,'monitor clears the complete swing envelope');
  }
  for(let i=0;i<2;i++){
    const delta=pair[i].getWorldPosition(new Vector3()).sub(prior[i]);
    assert.ok(delta.distanceTo(inward.clone().multiplyScalar(lk3RecessDepth))<1e-7);
  }
  for(const [i,u] of [-4.30,-3.74,-3.34,-2.82,-2.42,-1.65].entries()){
    const current=cast(u,-.42,-.65,2);
    assert.ok(current,'closed wall and door cannot become holes');
    const shift=depth(current.point)-depth(closed[i].point);
    assert.ok(Math.abs(shift-(i===5?0:lk3RecessDepth))<.025,'correct recessed face '+i+' shift '+shift);
  }
  for(const h of [-1.40,-.58,.13,.52,.79,1.15]){
    for(let i=0;i<30;i++){
      const u=-4.7+i*.092;
      assert.ok(cast(u,h,-.65,1.95),'closed facade has no new hole');
    }
  }
  const swing=new DoorSwings(), [a]=pair;
  const from=world(-2.80,-.4,-1.3);
  swing.toggle(a,a.parent.worldToLocal(from).z);
  swing.update(1,false,()=>false);
  for(const u of [-3.00,-2.80,-2.61])for(const h of [-1.39,-.45,.34]){
    assert.equal(cast(u,h,-.55,1.43),undefined,'no old invisible wall in the open threshold');
  }
});
