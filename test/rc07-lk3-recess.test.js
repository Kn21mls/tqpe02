import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {Raycaster, Vector3} from 'three';
import {MeshBVH} from 'three-mesh-bvh';
import {makeFlightMeshSweep} from '../player-clearance.js';
import {DoorSwings, installDoors, pairedRoomLeaf} from '../doors.js';
import {lk3Frame, lk3EntranceLateralShift, lk3PanelLateralShift, lk3PanelProjection, lk3PanelWidthRatio, lk3RecessDepth, recessLk3Entrance} from '../lk3-recess.js';
import {loadMapScene} from '../tools/check_map_geometry.js';

test('LK3 recess moves existing doors and adjacent facade, widens the panel behind the column and keeps the open route clear',async()=>{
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
  const unchanged=scene.getObjectsByProperty('isMesh',true).filter(m=>['granite','leather_red'].includes(m.material?.name)).map(m=>[m,m.geometry,m.matrixWorld.clone()]);
  assert.ok(unchanged.length>0);
  const samples=[-4.30,-3.74,-3.34,-2.82,-2.58,-1.65];
  const closed=samples.map(u=>cast(u,-.42,-3.05,5));
  assert.ok(closed.every(Boolean));
  const horizontalPoints=panel=>{
    const p=panel.geometry.attributes.position;
    return Array.from(new Set(panel.geometry.index.array),i=>panel.localToWorld(new Vector3().fromBufferAttribute(p,i)).sub(origin).dot(across));
  };
  const before=horizontalPoints(f.panel);
  const prior=pair.map(h=>h.getWorldPosition(new Vector3()));
  assert.equal(recessLk3Entrance(scene,doors),true);
  assert.equal(recessLk3Entrance(scene,doors),false);
  const monitor=scene.getObjectByName('RC07 LK3 wall monitor screen');
  const returnWall=scene.getObjectByName('RC07 LK3 panel return');
  assert.ok(monitor&&returnWall);
  monitor.geometry.computeBoundingBox(); returnWall.geometry.computeBoundingBox();
  const centre=monitor.geometry.boundingBox.getCenter(new Vector3()).sub(origin);
  assert.ok(centre.dot(across)-lk3EntranceLateralShift<-2.10 && centre.y>.59 && centre.dot(inward)<-.95 && centre.dot(inward)>-1.2);
  for(const offsetH of [-.14,0,.14])for(const offsetD of [-.26,0,.26]){
    const side=new Raycaster(world(-2.70+lk3EntranceLateralShift,centre.y+offsetH,centre.dot(inward)+offsetD),across,1e-5,1.2);
    assert.equal(side.intersectObjects(scene.getObjectsByProperty('isMesh',true),false)[0].object,monitor,'monitor face visible across whole width');
  }
  for(const [mesh,geometry,matrix] of unchanged){
    assert.equal(mesh.geometry,geometry);
    assert.ok(mesh.matrixWorld.equals(matrix));
  }
  const row=new Raycaster(world(2.43,0,-5),inward,0,6);
  const col=row.intersectObjects(unchanged.map(x=>x[0]).filter(m=>m.material.name==='granite'),false);
  assert.ok(col.length>0 && depth(col.at(-1).point)<-lk3PanelProjection-.1,'front face remains behind the unchanged column');
  const panel=scene.getObjectsByProperty('isMesh',true).find(m=>m.material.name==='values_panel');
  const horizontal=horizontalPoints(panel);
  assert.ok(Math.max(...horizontal)-Math.min(...horizontal)>4.35);
  for(const edge of [Math.min,Math.max]){
    const baseline=(edge(...before)+1.85)*lk3PanelWidthRatio-1.85;
    assert.ok(Math.abs(edge(...horizontal)-baseline-lk3PanelLateralShift)<1e-5);
  }
  for(const u of [Math.min(...horizontal)-.04, Math.max(...horizontal)+.04]){
    const ray=new Raycaster(world(u,0,-3.05),inward,0,1);
    const hit=ray.intersectObject(scene.getObjectByName('RC07 LK3 panel backing'),false)[0];
    assert.ok(hit,'both artwork edges sit on the continuous wall face');
  }
  for(let i=0;i<2;i++){
    const delta=pair[i].getWorldPosition(new Vector3()).sub(prior[i]);
    assert.ok(delta.distanceTo(inward.clone().multiplyScalar(lk3RecessDepth).addScaledVector(across,lk3EntranceLateralShift))<1e-7);
  }
  for(const [i,u] of samples.entries()){
    const current=cast(u+lk3EntranceLateralShift,-.42,-3.05,5);
    assert.ok(current,'closed wall and door cannot become holes');
    const shift=depth(current.point)-depth(closed[i].point);
    assert.ok(Math.abs(shift-(i===5?-lk3PanelProjection:lk3RecessDepth))<.025,'correct recessed face '+i+' shift '+shift);
  }
  for(const h of [-1.40,-.58,.13,.52,.79,1.15]){
    for(let i=0;i<30;i++){
      const u=-4.7+i*.092;
      assert.ok(cast(u,h,-3.05,5),'closed facade has no new hole');
    }
  }
  const sill=scene.getObjectByName('RC07 LK3 threshold floor');
  const skirting=scene.getObjectByName('RC07 LK3 side skirting');
  const down=new Vector3(0,-1,0);
  for(const d of [-.08,.12,.37,.69]){
    const hit=new Raycaster(world(-2.8+lk3EntranceLateralShift,-1.45,d),down,0,.10)
      .intersectObject(sill,false)[0];
    assert.ok(hit && Math.abs(hit.point.y-origin.y+1.515)<1e-5,'threshold caps the floor joint without a step');
  }
  for(const d of [-2.55,-1.7,-.8,.2]){
    const ray=new Raycaster(world(-2.28+lk3EntranceLateralShift,-1.46,d),across,0,.3);
    assert.ok(ray.intersectObject(skirting,false).length,'wall base is sealed along the return');
  }
  const rail=scene.getObjectsByProperty('isMesh',true).find(m=>m.material?.name.includes('Нержавейка поручней'));
  assert.ok(rail,'packed handrail exists');
  rail.geometry.boundsTree=new MeshBVH(rail.geometry);
  const railSweep=makeFlightMeshSweep([rail],.28);
  const step=inward.clone().multiplyScalar(2.4);
  const clearAt=u=>railSweep(world(u, .1, .94),1.62,step.x,0,step.z,.40);
  assert.ok(clearAt(-2.80-1.44)<1,'regression control: previously shifted opening runs into the handrail');
  assert.equal(clearAt(-2.80+lk3EntranceLateralShift),1,'doorway aligns with the walkable side of the landing');
  const swing=new DoorSwings(), [a]=pair;
  const from=world(-2.80+lk3EntranceLateralShift,-.4,-1.3);
  swing.toggle(a,a.parent.worldToLocal(from).z);
  swing.update(1,false,()=>false);
  for(const u of [-3.00,-2.80,-2.61])for(const h of [-1.39,-.45,.34]){
    assert.equal(cast(u+lk3EntranceLateralShift,h,-2.50,3.52),undefined,'no old invisible wall in the open threshold');
  }
});
