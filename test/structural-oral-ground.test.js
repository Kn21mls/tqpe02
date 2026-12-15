import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Group,Raycaster,Vector3} from 'three';
import {MeshBVH,acceleratedRaycast} from 'three-mesh-bvh';
import {loadMapScene} from '../tools/check_map_geometry.js';
import {makeFlightMeshSweep} from '../player-clearance.js';
import {repairRC07Fixtures} from '../rc07-fixtures.js';
import {restoreOralHall,applyGroundFloorReview,hallFrame} from '../oral-hall.js';

test('F1 review is opt-in: three usable lounge sections, supported tennis table and inset wall', async () => {
  const empty=new Group();
  assert.equal(applyGroundFloorReview(empty),false);
  assert.equal(empty.children.length,0);
  const asset=i=>new URL('../preview-assets/room-305/school.glb.part'+i,import.meta.url);
  const scene=await loadMapScene(Buffer.concat(await Promise.all([0,1].map(i=>readFile(asset(i))))));
  repairRC07Fixtures(scene);
  restoreOralHall(scene);
  const hall=scene.getObjectByName('Oral NIS • 1F');
  assert.ok(hall);
  const stock=new Map(), signs=[];
  scene.traverse(m=>{
    if(!m.isMesh)return;
    stock.set(m,m.material);
    if(/^77 · (Зелёный акрил|Лицевая сталь букв)$/.test(m.material.name))signs.push([m,m.geometry]);
  });
  assert.equal(signs.length,2);
  const shell='F1 · hall joinery · ';
  assert.ok(!hall.children.some(m=>m.name.startsWith(shell)));
  assert.equal(applyGroundFloorReview(scene),true);
  const children=hall.children.length;
  assert.equal(applyGroundFloorReview(scene),true);
  assert.equal(hall.children.length,children);
  for(const [mesh,mat] of stock) assert.equal(mesh.material,mat);
  for(const [mesh,geometry] of signs) assert.equal(mesh.geometry,geometry);

  const candidates=[], materials=new Set(stock.values());
  scene.traverse(m=>{
    if(!m.isMesh || m.isInstancedMesh)return;
    if(m.name.startsWith(shell))assert.ok(materials.has(m.material));
    const name=m.material.name;
    if(m.parent!==hall && !/^77 · |^85 · Керамика|^Oral • Керамогранит|^floor_f1$|^wall_class$/.test(name))return;
    m.geometry.boundsTree=new MeshBVH(m.geometry,{indirect:true});
    m.raycast=acceleratedRaycast;
    candidates.push(m);
  });
  const at=(u,v,y)=>new Vector3(u,y,-v).applyMatrix4(hallFrame);
  const sweep=makeFlightMeshSweep(candidates,.276);
  const check=(a,b)=>sweep(a,1.62,b.x-a.x,0,b.z-a.z,0);
  for(let i=0;i<3;i++){
    const angle=-Math.PI/2-.55+i*2*Math.PI/3;
    const radial=(r,t=angle)=>at(4.05+r*Math.cos(t),3.97+r*Math.sin(t),1.62);
    assert.equal(check(radial(2.25),radial(.82)),1,'inward '+i);
    assert.equal(check(radial(.82),radial(2.25)),1,'outward '+i);
    const seat=angle+Math.PI/3;
    assert.ok(check(radial(2.25,seat),radial(.82,seat))<.9,'arc should block '+i);
  }
  const down=new Vector3(0,-1,0);
  const hit=(point,direction=down,distance=2)=>{
    const ray=new Raycaster(point,direction,0,distance); ray.firstHitOnly=true;
    return ray.intersectObjects(candidates,false)[0];
  };
  const desk=hit(at(4.05,3.97,1));
  assert.equal(desk.object.material.name,'Oral • Шпон');
  assert.ok(Math.abs(desk.point.y-.467)<.001);
  for(const v of [-1.45,-3.41]){
    const top=hit(at(3.56,v,1.5));
    assert.match(top.object.material.name,/^77 · Теннис/);
    assert.ok(Math.abs(top.point.y-.755)<.002);
    assert.ok(hit(at(.786,v,1.5)).point.y<.01,'old tennis footprint must be clear');
  }
  const wheels=candidates.find(m=>m.material.name==='77 · Резиновые колёса');
  wheels.geometry.computeBoundingBox();
  assert.ok(Math.abs(wheels.geometry.boundingBox.min.y)<.0001);
  const across=new Vector3(1,0,0).transformDirection(hallFrame);
  for(const [v,name] of [[-5.21,/штукатурка/],[-6.12,/панель в нише/],[-7.09,/штукатурка/],[-8.83,/панель в нише/]]){
    const face=hit(at(4.8,v,1.32),across,3);
    assert.match(face.object.material.name,name,'wall at '+v);
  }
  // Quantized edges on both sides of the old tile patch need a continuous floor.
  for(const [u,v] of [[6.096,.8145],[4.398,.1995],[.994,6.159],[6.093,.8095],[6.104,.7],[6.108,.634]]){
    const ground=hit(at(u,v,.05),down,.07);
    assert.ok(ground && ground.point.y>=-.005,'seam at '+u+', '+v);
  }
});
