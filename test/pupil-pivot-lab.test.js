import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {AnimationMixer, Group, MathUtils, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {createPupilPivotLab} from '../tools/pupil-pivot-lab.js';
async function model(){const bytes=await readFile(new URL('../dist/characters/student-v2.glb',import.meta.url));return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(Uint8Array.from(bytes).buffer,'');}

function feet(rig) {
  let mesh;rig.traverse(o=>{if(o.isSkinnedMesh && o.material.name==='shoes')mesh=o;});
  const ids=['foot.L','foot.R'].map(b=>Array.from({length:mesh.geometry.attributes.position.count},(_,i)=>i)
    .filter(i=>mesh.skeleton.bones[mesh.geometry.attributes.skinIndex.getX(i)].userData.name===b));
  assert.deepEqual(ids.map(x=>x.length),[66,66]);
  const point=new Vector3();
  return () => {
    rig.updateMatrixWorld(true);
    return ids.map(items=>{
      const center=new Vector3();let floor=Infinity;
      for (const i of items) {mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld);center.add(point);floor=Math.min(floor,point.y);}
      return {center:center.multiplyScalar(1/items.length),floor};
    });
  };
}
function xz(a,b){return Math.hypot(a.x-b.x,a.z-b.z);}
test('actual packed v2 planted sole during symmetric 42° pivots, stationary anchor',async t=>{
  const gltf=await model();
  for(const sign of [-1,1]){
    const angle=sign*MathUtils.degToRad(42), rootA=new Group(), rootB=new Group();
    const left=clone(gltf.scene), right=clone(gltf.scene);rootA.add(left);rootB.add(right);
    const lab=createPupilPivotLab(right);assert.ok(lab);
    const rest=feet(left), corrected=feet(right);
    const idle=gltf.animations.find(c=>c.name==='idle');
    const before=new AnimationMixer(left), after=new AnimationMixer(right);
    before.clipAction(idle).play();after.clipAction(idle).play();
    before.setTime(0);after.setTime(0);lab.captureIdle();
    const pinned=sign===1?1:0;
    const start=[rest(),corrected()];
    let stock=0, treatment=0, supportHeight=0, peakSwing=0, second=0, secondFrom;
    for(let i=1;i<100;i++){
      const p=i/100, yaw=MathUtils.smoothstep(p,0,1)*angle;
      rootA.rotation.y=rootB.rotation.y=yaw;
      before.setTime(p*.62);after.setTime(p*.62);
      assert.equal(lab.pose(p,angle),true);
      rootA.updateMatrixWorld(true);rootB.updateMatrixWorld(true);
      const a=rest(),b=corrected();
      if(p<=.58){
        stock=Math.max(stock,xz(a[pinned].center,start[0][pinned].center));
        treatment=Math.max(treatment,xz(b[pinned].center,start[1][pinned].center));
        supportHeight=Math.max(supportHeight,Math.abs(b[pinned].floor));
        peakSwing=Math.max(peakSwing,b[1-pinned].floor);
      }
      if(p>=.48){
        secondFrom??=b[1-pinned].center.clone();
        second=Math.max(second,xz(b[1-pinned].center,secondFrom));
        supportHeight=Math.max(supportHeight,Math.abs(b[1-pinned].floor));
      }
    }
    assert.ok(stock>.07);
    assert.ok(treatment<.012, treatment); assert.ok(second<.010, second);
    assert.ok(supportHeight<.006,supportHeight);
    assert.ok(peakSwing>.035 && peakSwing<.060,peakSwing);
    assert.deepEqual(rootB.position.toArray(),[0,0,0]);
    assert.equal(lab.pose(.5,Math.PI/2),false,'not designed for fast continuous turns');
    t.diagnostic(`direction ${sign}: first support max drift stock ${(stock*1000).toFixed(1)} → ${(treatment*1000).toFixed(1)} mm, second planted ${(second*1000).toFixed(1)}mm, peak swing ${(peakSwing*1000).toFixed(1)}mm, support vertical abs ${(supportHeight*1000).toFixed(1)}mm`);
  }
});

test('requires an explicit idle bind, refuses changed limb dimensions, and resets exact joints at endpoints',async()=>{
  const {scene}=await model();
  const stock=clone(scene), incompatible=clone(scene);
  incompatible.getObjectByName('shinL').position.y+=.02;
  assert.equal(createPupilPivotLab(incompatible),null);
  const lab=createPupilPivotLab(stock);
  assert.equal(lab.pose(.5,.5),false);
  const shin=stock.getObjectByName('shinL');
  const initial=shin.quaternion.toArray();
  lab.captureIdle();
  assert.equal(lab.pose(.35,.5),true);
  assert.notDeepEqual(shin.quaternion.toArray(),initial);
  assert.equal(lab.pose(1,.5),true);
  assert.deepEqual(shin.quaternion.toArray(),initial);
});
