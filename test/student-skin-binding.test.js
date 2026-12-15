import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {AnimationMixer, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {studentModelURL} from '../student-model.js';
import {readStudentGlb} from '../tools/student/repair_student_skin.mjs';

const originalBinLength=22780;
const sha=value=>createHash('sha256').update(value).digest('hex');
const bytes=await readFile(new URL('../dist/'+studentModelURL,import.meta.url));
const rig=()=>new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  .parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');

test('the corrective glTF edit preserves the original packed v2 data outside two skin views', async () => {
  const {json,binary}=readStudentGlb(await readFile(new URL('../dist/characters/student-v2.glb',import.meta.url)));
  const excluded=[2,3];
  const structure={...json,buffers:json.buffers.map((b,i)=>i===0?{}:b),
    bufferViews:json.bufferViews.map((view,i)=>excluded.includes(i)?{}:view)};
  assert.equal(sha(binary.subarray(0,originalBinLength)),
    'fb6eff3876478fc9cef41295c7d856e454724bb6fd73e89a4082d83b5bea2180');
  assert.equal(sha(JSON.stringify(structure)),
    'ee888bbf57a9029af1d543bba034db89271bbea5b2088b1fd215621077c2e80c');
  assert.equal(binary.length,originalBinLength+2*4904);
  for(const [i,viewId] of excluded.entries())
    assert.equal(json.bufferViews[viewId].byteOffset,originalBinLength+i*4904);
});

test('packed pupil vertices follow their real foot, hand and head bones during animation', async () => {
  const {scene,animations}=await rig();
  scene.updateMatrixWorld(true);
  const meshes=new Map(), bones=new Map();
  scene.traverse(o=>{
    if(o.isSkinnedMesh) meshes.set(o.material.name,o);
    if(o.isBone) bones.set(o.userData.name??o.name,o);
  });
  const cases=[
    ['shoes','foot.L','walk',p=>p.x>.05],
    ['shoes','foot.R','run',p=>p.x<-.05],
    ['skin','hand.L','clap',p=>p.x>.17 && p.y<.9],
    ['skin','hand.R','wave',p=>p.x<-.17 && p.y<.9],
    ['face','head','crouch_idle',p=>p.y>1.62],
    ['hair','head','getup',()=>true],
  ];
  for(const [material,boneName,clipName,select] of cases) {
    const mesh=meshes.get(material), bone=bones.get(boneName), attrs=mesh.geometry.attributes;
    const indices=[];
    for(let i=0;i<attrs.position.count;i++) {
      const p=new Vector3().fromBufferAttribute(attrs.position,i).applyMatrix4(mesh.matrixWorld);
      if(!select(p)) continue;
      assert.equal(mesh.skeleton.bones[attrs.skinIndex.getX(i)],bone,`${material} vertex ${i}`);
      assert.ok(attrs.skinWeight.getX(i)>.999);
      indices.push(i);
    }
    assert.ok(indices.length>20);
    const positions=()=>indices.map(i=>mesh.getVertexPosition(i,new Vector3()).applyMatrix4(mesh.matrixWorld));
    const unposed=positions(), offsets=unposed.map(p=>bone.worldToLocal(p.clone()));
    const mixer=new AnimationMixer(scene), clip=animations.find(c=>c.name===clipName);
    mixer.clipAction(clip).play();
    let moved=0;
    for(const sample of [.2,.4,.65,.9]) {
      mixer.setTime(clip.duration*sample);
      scene.updateMatrixWorld(true);
      for(const [i,p] of positions().entries()) {
        moved=Math.max(moved,p.distanceTo(unposed[i]));
        assert.ok(bone.worldToLocal(p.clone()).distanceTo(offsets[i])<.002,`${material} must follow ${boneName}`);
      }
    }
    assert.ok(moved>.025,`${clipName}: the linked surface visibly traverses 25 mm in sample space`);
    mixer.stopAllAction();
    scene.updateMatrixWorld(true);
  }
});
