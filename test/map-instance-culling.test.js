import assert from 'node:assert/strict';
import test from 'node:test';
import {Box3, BoxGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Vector3} from 'three';
import {MeshBVH} from 'three-mesh-bvh';
import {boxOutsideFrustum,createMapInstanceCulling} from '../map-instance-culling.js';

const camera=new PerspectiveCamera(55,1,.1,30);
function fixture() {
  const scene = new Scene(), geometry = new BoxGeometry(1,1,1,6,6,6);
  geometry.clearGroups();
  geometry.boundsTree = new MeshBVH(geometry);
  const source = new InstancedMesh(geometry,new MeshBasicMaterial(),5);
  const at = (x,y,z) => new Matrix4().makeTranslation(x,y,z);
  [at(-50,0,-6),at(-1,0,-6),at(0,50,-6),at(1,0,-6),at(0,0,6)].forEach((m,i)=>source.setMatrixAt(i,m));
  source.matrixAutoUpdate = false;
  scene.add(source);
  scene.updateMatrixWorld(true);
  return {scene,geometry,source,at};
}
test('whole map instance group uses one shared-geometry render proxy in source instance order',()=>{
  const {scene,geometry,source}=fixture(), culling=createMapInstanceCulling([source],new Map());
  assert.equal(scene.children.length,1,'no proxy unless actually pruned');
  const snapshot=source.instanceMatrix.array.slice(), temp=new Matrix4();
  culling.begin(camera);
  const [,proxy]=scene.children;
  assert.equal(source.visible,false);
  assert.equal(proxy.visible,true);
  assert.equal(proxy.geometry,geometry);
  assert.equal(proxy.count,2);
  const selected=[];
  for (let i=0;i<2;i++) {
    proxy.getMatrixAt(i,temp);
    selected.push(temp.elements[12]);
  }
  assert.deepEqual(selected,[-1,1]);
  assert.deepEqual(source.instanceMatrix.array,snapshot);
  assert.equal(source.count,5);
  const changed=proxy.instanceMatrix.version;
  culling.end();
  assert.equal(source.visible,true);
  assert.equal(proxy.visible,false);
  culling.begin(camera);
  assert.equal(proxy.instanceMatrix.version,changed,'unchanged visibility must not upload matrices again');
  culling.end();
});
test('mutable instances, changed geometry and dynamic doors retain the original path',()=>{
  const {scene,source,at}=fixture(), culling=createMapInstanceCulling([source],new Map());
  source.setMatrixAt(0,at(0,0,-7));
  source.instanceMatrix.needsUpdate=true;
  culling.begin(camera);culling.end();
  assert.equal(scene.children.length,1);
  assert.equal(source.visible,true);
  const current = createMapInstanceCulling([source],new Map());
  source.geometry.index.needsUpdate=true;
  current.begin(camera);current.end();
  assert.equal(scene.children.length,1);
  assert.equal(source.visible,true);
  const hinged=createMapInstanceCulling([source], new Map([[source,scene]]));
  hinged.begin(camera);hinged.end();
  assert.equal(scene.children.length,1);
});
test('box culling keeps geometry touching clip plane and respects pre-existing hidden state',()=>{
  const plane={normal:new Vector3(1,0,0),constant:0};
  assert.equal(boxOutsideFrustum(new Box3(new Vector3(-3,-1,-1),new Vector3(0,1,1)),[plane]),false);
  assert.equal(boxOutsideFrustum(new Box3(new Vector3(-3,-1,-1),new Vector3(-.0005,1,1)),[plane]),false);
  assert.equal(boxOutsideFrustum(new Box3(new Vector3(-3,-1,-1),new Vector3(-.01,1,1)),[plane]),true);
  const {scene,geometry}=fixture(), obstacle=new Mesh(geometry,new MeshBasicMaterial());
  obstacle.position.set(0,0,9);obstacle.updateMatrix();obstacle.matrixAutoUpdate=false;
  scene.add(obstacle);scene.updateMatrixWorld(true);
  const culling=createMapInstanceCulling([obstacle],new Map());
  culling.begin(camera);
  assert.equal(obstacle.visible,false);
  culling.end();
  assert.equal(obstacle.visible,true);
  obstacle.visible=false;
  culling.begin(camera);culling.end();
  assert.equal(obstacle.visible,false);
});
