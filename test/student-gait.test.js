import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {AnimationMixer, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {clipRate, studentModelURL} from '../student-model.js';

const count=240;
const dtRecord=clip=>clip.duration/count;
const longest=windows=>windows.reduce((best,next)=>next.length>best.length?next:best,[]);
const rms=points=>Math.sqrt(points.reduce((total,p)=>total+p*p,0)/points.length);

async function loadPupil() {
  const bytes=await readFile(new URL('../dist/'+studentModelURL,import.meta.url));
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
}

function sampleDeformedSoles(scene, clip) {
  let shoes;
  scene.traverse(node=>{ if(node.isSkinnedMesh && node.material.name==='shoes') shoes=node; });
  assert.ok(shoes);
  scene.updateMatrixWorld(true);
  const {position,skinIndex}=shoes.geometry.attributes, point=new Vector3();
  const deformed=i=>shoes.getVertexPosition(i,point).applyMatrix4(shoes.matrixWorld);
  const indices=['foot.L','foot.R'].map(name=>Array.from({length:position.count},(_,i)=>i).filter(i=>{
    const bone=shoes.skeleton.bones[skinIndex.getX(i)];
    return bone.userData.name===name && deformed(i).y<.01;
  }));
  assert.deepEqual(indices.map(v=>v.length),[4,4],'measure actual authored sole points, not ankle positions');
  const mixer=new AnimationMixer(scene);
  mixer.clipAction(clip).play();
  const samples=[];
  for(let frame=0;frame<count;frame++){
    mixer.setTime(frame*dtRecord(clip));
    scene.updateMatrixWorld(true);
    samples.push(indices.map(side=>{
      let y=Infinity,x=0,z=0;
      for(const i of side){
        const p=deformed(i);
        y=Math.min(y,p.y);
        x+=p.x;
        z+=p.z;
      }
      return {x:x/side.length,y,z:z/side.length};
    }));
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(scene);
  return samples;
}

function stance(samples,side) {
  const windows=[];
  let current=[];
  for(let frame=0;frame<count*2;frame++){
    const sample=samples[frame%count], p=sample[side];
    const prev=samples[(frame+count-1)%count][side];
    // At the selected shoe's lowest sole, close to the floor, moving back in
    // the clip, and distinctly below the other foot. This excludes the swing.
    if(p.y>=-.04 && p.y<=.02 && sample[1-side].y-p.y>.05 && p.z>prev.z) current.push(frame);
    else if(current.length){
      if(current[0]<count) windows.push(current);
      current=[];
    }
  }
  const main=longest(windows);
  assert.ok(main.length>=24,'a genuine continuous stance segment is present');
  return main.map(frame=>({frame,...samples[frame%count][side]}));
}

function floorSlip(path, authoredDt, speed, rate) {
  const first=path[0];
  return rms(path.map(p=>{
    const travel=(p.frame-first.frame)*authoredDt*speed/rate;
    return Math.hypot(p.x-first.x,p.z-first.z-travel);
  }));
}

test('v2 walking and running playback materially reduce flat-floor planted shoe slide', async t=>{
  const {scene,animations}=await loadPupil();
  for(const [name,speed,oldRate] of [['walk',2.4,2.4/1.3],['run',4.3,1.5]]){
    const clip=animations.find(clip=>clip.name===name);
    const samples=sampleDeformedSoles(scene,clip);
    for(const side of [0,1]){
      const path=stance(samples,side),dt=dtRecord(clip);
      const before=floorSlip(path,dt,speed,oldRate), after=floorSlip(path,dt,speed,clipRate(name,speed));
      assert.ok(before>.10,'original timing produced measurable slide in the same fixture');
      assert.ok(after<.025 && after<before*.25,`${name} foot ${side}: ${before} -> ${after} m RMS`);
      t.diagnostic(`${name} foot ${side}: ${(before*100).toFixed(2)} -> ${(after*100).toFixed(2)} cm RMS`);
    }
  }
});
