// Mechanical correction of the two skin streams in the original packed v2.
// Usage: node tools/student/repair_student_skin.mjs student-v1.glb original-v2.glb corrected-v2.glb
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';

const sourceHash = '28fc64ee9d367183fc58785983f62f38dd04c87acb6ce774a95d01a92ed34980';
const targetHash = '864d4dc2a56233b223a65e20f43c7d3584cf6cbe6137c9aa6e3529650066fe38';
const tolerance = .0002; // metres, covers both assets' bind-space quantization
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

export function readStudentGlb(bytes) {
  assert.equal(bytes.toString('ascii',0,4),'glTF');
  assert.equal(bytes.readUInt32LE(4),2);
  assert.equal(bytes.readUInt32LE(8),bytes.length);
  const length = bytes.readUInt32LE(12);
  assert.equal(bytes.toString('ascii',16,20),'JSON');
  const binary = bytes.subarray(28+length);
  assert.equal(bytes.readUInt32LE(20+length),binary.length);
  assert.equal(bytes.readUInt32LE(24+length),0x004e4942);
  return {json:JSON.parse(bytes.toString('utf8',20,20+length)),binary};
}

async function loadRig(bytes) {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
  const meshes = new Map();
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return;
    assert.ok(!meshes.has(mesh.material.name),'one primitive per known material');
    meshes.set(mesh.material.name,mesh);
  });
  assert.equal(meshes.size,8);
  return meshes;
}

const boneName = bone => bone.userData.name ?? bone.name;
const position = (mesh,index) => new Vector3()
  .fromBufferAttribute(mesh.geometry.attributes.position,index).applyMatrix4(mesh.matrixWorld);
function weightsAt(mesh, index) {
  const joints = mesh.geometry.attributes.skinIndex, weights = mesh.geometry.attributes.skinWeight;
  const influences = [];
  for (let slot=0; slot<4; slot++) {
    const weight = Math.round(weights.getComponent(index,slot)*255);
    if (weight) influences.push([boneName(mesh.skeleton.bones[joints.getComponent(index,slot)]),weight]);
  }
  assert.equal(influences.reduce((total,[,weight])=>total+weight,0),255,'source weights must be normalized');
  return influences;
}

function topologySignature(index, lookup, points, material) {
  const faces = [], caps = new Map();
  for (let i=0; i<index.count; i+=3) {
    const [a,b,c]=[0,1,2].map(k=>lookup[index.getX(i+k)]);
    // The two shipped pants exports triangulate the same flat cylinder caps
    // differently. Verify their oriented polygon boundaries and covered areas
    // instead of mistaking a different interior diagonal for changed art.
    const vertices=[a,b,c], [p,q,r]=vertices.map(v=>points[v]);
    const plane=material==='trousers' && [.075,.5].find(y=>[p,q,r].every(v=>Math.abs(v.y-y)<tolerance));
    if (plane) {
      const area=(q.x-p.x)*(r.z-p.z)-(q.z-p.z)*(r.x-p.x);
      const key=[plane,Math.sign(area)].join('/');
      const cap=caps.get(key)??{area:0,edges:new Map()};
      cap.area+=area;
      for(let k=0;k<3;k++){
        const x=vertices[k],y=vertices[(k+1)%3], sign=x<y?1:-1, edge=x<y?`${x}/${y}`:`${y}/${x}`;
        cap.edges.set(edge,(cap.edges.get(edge)??0)+sign);
      }
      caps.set(key,cap);
      continue;
    }
    const first=Math.min(a,b,c);
    faces.push((first===a ? [a,b,c] : first===b ? [b,c,a] : [c,a,b]).join('/'));
  }
  return {faces:faces.sort(), caps:[...caps].sort(([a],[b])=>a.localeCompare(b))
    .map(([key,{area,edges}])=>[key,area.toFixed(9),[...edges].filter(([,direction])=>direction!==0).sort()])};
}

async function compareRigSkin(sourceBytes,targetBytes) {
  const source=await loadRig(sourceBytes), target=await loadRig(targetBytes);
  let maxDelta=0, vertexCount=0;
  const transfers=new Map();
  for (const [name, previous] of source) {
    const next=target.get(name), a=previous.geometry, b=next?.geometry;
    assert.ok(b,`missing material ${name}`);
    assert.equal(a.attributes.position.count,b.attributes.position.count);
    assert.equal(a.index.count,b.index.count);
    const points=Array.from({length:a.attributes.position.count},(_,i)=>position(previous,i));
    const skin=points.map((_,i)=>weightsAt(previous,i));
    const label=skin.map(w=>JSON.stringify(w.slice().sort()));
    const nearest = point => {
      const candidates=[];
      let delta=Infinity;
      for(let i=0;i<points.length;i++){
        const d=points[i].distanceTo(point);
        if(d<=tolerance){candidates.push(i);delta=Math.min(delta,d);}
      }
      assert.ok(candidates.length,`unmatched ${name} vertex`);
      assert.equal(new Set(candidates.map(i=>label[i])).size,1,`ambiguous ${name} skin`);
      return {match:candidates[0],delta};
    };
    const canonicalA=points.map(point=>nearest(point).match);
    const selected=points.map((_,i)=>{
      const {match,delta}=nearest(position(next,i));
      maxDelta=Math.max(maxDelta,delta);
      return match;
    });
    assert.deepEqual(topologySignature(a.index,canonicalA,points,name),topologySignature(b.index,selected,points,name),`oriented ${name} topology`);

    const byName=new Map(next.skeleton.bones.map((bone,i)=>[boneName(bone),i]));
    assert.equal(byName.size,19);
    const joints=Buffer.alloc(selected.length*4), weights=Buffer.alloc(selected.length*4);
    for (let i=0;i<selected.length;i++) {
      skin[selected[i]].forEach(([bone,weight],slot)=>{
        const index=byName.get(bone);
        assert.ok(Number.isInteger(index) && index>=0 && index<19,`unmapped bone ${bone}`);
        joints[4*i+slot]=index;
        weights[4*i+slot]=weight;
      });
    }
    vertexCount+=selected.length;
    transfers.set(name,{joints,weights});
  }
  return {transfers,maxDelta,vertexCount};
}

export async function repairStudentSkin(sourceBytes, targetBytes) {
  assert.equal(sha(sourceBytes),sourceHash,'expected the exact v1 reference');
  assert.equal(sha(targetBytes),targetHash,'expected the exact original packed v2, not a modified asset');
  const {json,binary}=readStudentGlb(targetBytes);
  const {transfers,maxDelta,vertexCount}=await compareRigSkin(sourceBytes,targetBytes);
  const keys=['JOINTS_0','WEIGHTS_0'];
  const primitives=json.meshes.flatMap(mesh=>mesh.primitives);
  const views=keys.map(key=>json.accessors[primitives[0].attributes[key]].bufferView);
  const tail=views.map(index=>Buffer.alloc(json.bufferViews[index].byteLength));
  for (const primitive of primitives) {
    const data=transfers.get(json.materials[primitive.material].name);
    for (const [i, key] of keys.entries()) {
      const acc=json.accessors[primitive.attributes[key]], values=i===0 ? data.joints : data.weights;
      assert.equal(acc.bufferView,views[i]);
      assert.equal(acc.type,'VEC4');
      assert.equal(acc.componentType,5121);
      assert.equal(Boolean(acc.normalized),i===1);
      assert.equal(acc.count*4,values.length);
      assert.equal(values.copy(tail[i],acc.byteOffset??0),values.length);
    }
  }
  // Keep the entire original BIN as an unchanged prefix, including all
  // geometry, transforms, materials and animations. Repoint two existing
  // skin-only views to appended bytes; their accessor indices do not change.
  let offset=binary.length;
  for(const [i,index] of views.entries()) {
    const view=json.bufferViews[index];
    assert.deepEqual(json.accessors.filter(a=>a.bufferView===index).length,primitives.length);
    assert.equal(view.byteStride,4);
    delete view.extensions;
    view.buffer=0;
    view.byteOffset=offset;
    offset+=tail[i].length;
  }
  json.buffers[0].byteLength=offset;
  const content=Buffer.from(JSON.stringify(json));
  const padded=Buffer.alloc((content.length+3)&~3,0x20);
  content.copy(padded);
  const header=Buffer.from(targetBytes.subarray(0,20));
  const binHeader=Buffer.from(targetBytes.subarray(20+targetBytes.readUInt32LE(12),28+targetBytes.readUInt32LE(12)));
  header.writeUInt32LE(28+padded.length+offset,8);
  header.writeUInt32LE(padded.length,12);
  binHeader.writeUInt32LE(offset,0);
  return {glb:Buffer.concat([header,padded,binHeader,binary,...tail]),maxDelta,vertexCount};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [source,target,out]=process.argv.slice(2);
  assert.ok(source && target && out,'provide both inputs and a separate new output path');
  assert.ok([source,target].every(input=>resolve(input)!==resolve(out)),'do not overwrite either input');
  const {glb,maxDelta,vertexCount}=await repairStudentSkin(await readFile(source),await readFile(target));
  await writeFile(out,glb,{flag:'wx'});
  console.log('Rebound %d vertices, max bind delta %s mm; GLB sha256 %s',
    vertexCount,(maxDelta*1000).toFixed(3),sha(glb));
}
