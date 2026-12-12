import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Group,Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {createStudentActor,studentModelURL} from '../student-model.js';

const raw=await readFile(new URL('../dist/'+studentModelURL,import.meta.url));
const pupil=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(Uint8Array.from(raw).buffer,'');
function setup(){
  const actor=createStudentActor(pupil),root=new Group();
  root.add(actor.root);
  let shoes;
  root.traverse(x=>{if(x.isSkinnedMesh&&x.material.name==='shoes')shoes=x});
  const {position,skinIndex}=shoes.geometry.attributes;
  const ids=['L','R'].map(side=>Array.from({length:position.count},(_,i)=>i)
    .filter(i=>shoes.skeleton.bones[skinIndex.getX(i)].userData.name==='foot.'+side));
  function sample(dt,yaw,motion={}){
    root.rotation.y=yaw;
    actor.update(dt,{yaw,speed:0,forward:0,right:0,...motion});
    root.updateMatrixWorld(true);
    return ids.map(list=>{
      const p=new Vector3(),c=new Vector3();
      for(const i of list)c.add(shoes.getVertexPosition(i,p).applyMatrix4(shoes.matrixWorld));
      return c.divideScalar(list.length);
    });
  }
  return {actor,sample,root};
}
test('90 degree left and right turns hold the support shoe during swing at 30 and 60 Hz',()=>{
  for(const fps of [30,60])for(const sign of [-1,1]){
    const {sample,root,actor}=setup();
    const dt=1/fps;
    let start;
    for(let i=0;i<fps;i++)start=sample(dt,0);
    const support=sign>0?1:0;
    let slip=0,lift=0;
    for(let i=1;i<=fps*.6;i++){
      const feet=sample(dt,sign*Math.PI*.5*i/(fps*.6));
      if(i<=fps*.19){
        slip=Math.max(slip,feet[support].distanceTo(start[support]));
        lift=Math.max(lift,feet[1-support].y-start[1-support].y);
      }
    }
    assert.ok(slip<.03,'support displacement '+slip);
    assert.ok(lift>.032,'free foot lift '+lift);
    for(let i=0;i<fps;i++)sample(dt,sign*Math.PI*.5);
    assert.equal(actor.needsFrame,false);
    assert.equal(root.position.length(),0);
    actor.dispose();
  }
});
test('side travel keeps ankle order, step probes sleep on the flat and release after a rise',()=>{
  const {sample,actor}=setup();
  let casts=0;
  const groundAt=x=>{casts++;return x>0?.15:0};
  for(let i=0;i<120;i++){
    const [l,r]=sample(1/60,0,{right:.04,speed:2.4,groundY:0,groundAt,groundX:0,groundZ:0});
    assert.ok(l.x>r.x,'shoes crossed');
  }
  assert.equal(casts,0);
  for(let i=0;i<60;i++)sample(1/60,0,{groundY:.15,groundAt,groundX:0,groundZ:0});
  assert.ok(casts>0&&casts<=12);
  assert.equal(actor.needsFrame,false);
  actor.dispose();
});

test('the first person setback plants both soles on the previous stair even after stopping',()=>{
  for(const direction of [-1,1]){
    const {sample,actor}=setup();
    const dt=1/60, tread=.1385*direction;
    let casts=0;
    const stance={groundX:0,groundY:0,groundZ:0,bodyRear:.31,
      groundAt(x,y,z){casts++;return z>.16 ? 0 : tread;}};
    let base,feet;
    for(let i=0;i<30;i++)base=sample(dt,0,stance);
    stance.groundY=tread;
    for(let i=0;i<60;i++)feet=sample(dt,0,stance);
    for(let i=0;i<2;i++)assert.ok(Math.abs(feet[i].y+tread-base[i].y)<.006);
    assert.ok(casts>0 && casts<=12);
    assert.equal(actor.needsFrame,false);
    const stopped=casts;
    for(let i=0;i<60;i++)sample(dt,0,stance);
    assert.equal(casts,stopped);
    stance.groundZ=-.5;
    sample(dt,0,{...stance,forward:.04,speed:2.4});
    for(let i=0;i<60;i++)feet=sample(dt,0,stance);
    for(let i=0;i<2;i++)assert.ok(Math.abs(feet[i].y-base[i].y)<.006);
    assert.equal(actor.needsFrame,false);
    actor.dispose();
  }
});
