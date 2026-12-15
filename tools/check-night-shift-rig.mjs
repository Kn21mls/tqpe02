import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {AnimationMixer, Vector3, MathUtils} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {loadMapCollision} from './check_map_geometry.js';
import {chooseClip, studentModelURL} from '../student-model.js';
import {withGroundedCrouch} from '../student-crouch.js';
const dist=new URL('../dist/',import.meta.url), sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const mapConfig=JSON.parse(await readFile(new URL('school-map.json',dist),'utf8'));
const mapBytes=await readFile(new URL(mapConfig.geometry.url,dist));
const rigBytes=await readFile(new URL(studentModelURL,dist));
if(sha(mapBytes)!==mapConfig.geometry.sha256)throw Error('map sha');
const {hit}=await loadMapCollision(mapBytes,{extended:true});
const down=new Vector3(0,-1,0), start=new Vector3();
const sample=(x,z,y=5.25)=>{const m=hit(start.set(x,y,z),down,5.2);return m && [m.point.y,m.object.material.name]};
const paths=[];
for(let x=83;x<=90;x+=.1)for(const axis of ['x','z']){
  const positions=[];
  for(let step=28;step<36;step+=.025){
    const [sx,sz]=axis==='z'?[x,step]:[step+54,x-54];
    const m=sample(sx,sz);
    if(m){const y=Math.round(m[0]*1000)/1000;
      if(!positions.at(-1) || Math.abs(y-positions.at(-1)[2])>.012) positions.push([sx,sz,y,m[1]]);
    }
  }
  const maxRun=positions.reduce((best,p,i)=>{
    if(i+4>=positions.length)return best;
    const first=positions[i], diffs=positions.slice(i+1,i+5).map((m,j)=>m[2]-positions[i+j][2]);
    const count=diffs.every(d=>d>.1&&d<.28)||diffs.every(d=>d<-.1&&d>-.28);
    return count ? [...best,positions.slice(i,i+5)] : best;
  },[]);
  if(maxRun.length)paths.push(...maxRun);
}
const gltf=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(Uint8Array.from(rigBytes).buffer,'');
const scene=clone(gltf.scene); let shoes;
scene.traverse(o=>{if(o.isSkinnedMesh && o.material.name==='shoes')shoes=o});
const sets=['foot.L','foot.R'].map(b=>Array.from({length:shoes.geometry.attributes.position.count},(_,i)=>i).filter(i=>shoes.skeleton.bones[shoes.geometry.attributes.skinIndex.getX(i)].userData.name===b));
const point=new Vector3();
function shoesNow(){scene.updateMatrixWorld(true);return sets.map(ids=>{
  let x=0,z=0,y=Infinity;
  for(const i of ids){shoes.getVertexPosition(i,point).applyMatrix4(shoes.matrixWorld); x+=point.x; z+=point.z; y=Math.min(y,point.y);}
  return {x:x/ids.length,z:z/ids.length,y};
})}
const clips=withGroundedCrouch(gltf.scene,gltf.animations), results={};
const mixer=new AnimationMixer(scene);
for(const name of ['idle','walk','run','crouch_idle','crouch_walk','carry']){
  const clip=clips.find(c=>c.name===name);mixer.stopAllAction();mixer.clipAction(clip).play();
  let verticalDifference=0, lowest=Infinity;
  for(let i=0;i<240;i++){mixer.setTime(i/240*clip.duration);const [l,r]=shoesNow();verticalDifference=Math.max(verticalDifference,Math.abs(l.y-r.y));lowest=Math.min(lowest,l.y,r.y);}
  mixer.setTime(0);const s=shoesNow();
  results[name]={duration:clip.duration,soleHeightMin:lowest,maxLeftRightSoleHeightDelta:verticalDifference,
    slideIfTurned90AtFixedFootAnchor:s.map(p=>Math.SQRT2*Math.hypot(p.x,p.z))};
}
console.log(JSON.stringify({rigSha:sha(rigBytes),mapSha:sha(mapBytes),clips:clips.map(x=>x.name),clipSelections:{
  turningWhileStationary:chooseClip({speed:0,angularSpeed:Math.PI/2}),
  onStairAtNormalPace:chooseClip({speed:2.4,stepRise:.2}), holdingPeerStopped:chooseClip({carry:true,gripping:true}), holdingPeerMoving:chooseClip({carry:true,gripping:true,speed:2.25})},
  usableStairRuns:paths.length,stairExamples:paths.slice(0,3),results},null,2));
