import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import assert from 'node:assert/strict';
import {Scene, PerspectiveCamera} from 'three';
import {createOperatorsWorldReplay} from '../operators-world-replay.js';

test('school replay renders on a separate camera and disposes its scoped actor/event layer', () => {
  const scene = new Scene(), live = new PerspectiveCamera(72, 1.6);
  live.position.set(8, 5, 1);
  const replay = createOperatorsWorldReplay(scene);
  const layer = scene.children[0];
  assert.equal(replay.view(live), null);
  const frame = {at:1000, camera:[13, 2, 9, .9, -.2],
    actors:[['a', [13, 3, 6, 0, 0]]], events:[{at:750, position:[13, 2, 5], kind:'stunt'}]};
  replay.setFrame(frame);
  const view = replay.view(live);
  assert.notEqual(view, live);
  assert.deepEqual(view.position.toArray(), [13, 2, 9]);
  assert.deepEqual(live.position.toArray(), [8, 5, 1]);
  assert.equal(view.fov, 72);
  assert.equal(view.rotation.y, .9);
  assert.equal(view.rotation.x, -.2);
  assert.equal(layer.children[0].visible, true);
  assert.equal(layer.children[1].visible, false);
  assert.equal(layer.children[3].visible, true);
  replay.setFrame({...frame, at:1800, actors:[]});
  assert.ok(layer.children.every(mesh => !mesh.visible));
  replay.setFrame(null);
  assert.equal(layer.visible, false);
  replay.dispose();
  assert.equal(scene.children.length, 0);
});

test('door film angles apply only within replay rendering and restore on an error', () => {
  const scene = new Scene(), replay = createOperatorsWorldReplay(scene);
  const doors = new Map([['x', new Scene()], ['y', new Scene()]]);
  const x = doors.get('x'), y = doors.get('y');
  x.rotation.y = .45;
  y.rotation.y = .9;
  replay.setFrame({at:0, camera:[0,0,0,0], actors:[],events:[],doors:[['x',-1]]});
  assert.throws(() => replay.withDoors(doors, () => {
    assert.equal(x.rotation.y, -Math.PI/2);
    assert.equal(y.rotation.y, 0);
    throw new Error('render failed');
  }), /render failed/);
  assert.equal(x.rotation.y, .45);
  assert.equal(y.rotation.y, .9);
});

test('the authored student rig anchors to accepted replay feet, not the lens marker', async () => {
  const bytes = await readFile(new URL('../dist/characters/student-v2.glb', import.meta.url));
  const model = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const scene = new Scene();
  const replay = createOperatorsWorldReplay(scene, model);
  const layer = scene.children[0];
  const base = {at:0, clipId:1, camera:[0,1.62,0,0], events:[]};
  replay.setFrame({...base, actors:[['ab',[.1,1.2,-2,.45,0],{feet:.25,flags:1,speed:0}]]});
  const actor = layer.children[4];
  assert.equal(layer.children[0].visible,false,'legacy sphere hidden for this reconstructed actor');
  assert.equal(actor.visible,true);
  assert.deepEqual(actor.position.toArray(),[.1,.25,-2]);
  assert.equal(actor.rotation.y,.45);
  let skinned = 0;
  actor.traverse(node=>{ if(node.isSkinnedMesh) skinned++; });
  assert.ok(skinned>0);
  replay.setFrame({...base, at:120, actors:[]});
  assert.equal(actor.visible,false,'actors omitted from the recorded view remain absent');
  replay.setFrame({...base, clipId:2, actors:[]});
  assert.equal(layer.children.includes(actor),false,'clip switch discards old rig');
  const apparition=[3,.4,-4,.1,7,'wave',560];
  replay.setFrame({...base, clipId:2, at:120, actors:[], apparition});
  const fictional=layer.children[4];
  assert.equal(fictional.visible,true);
  assert.deepEqual(fictional.position.toArray(),[3,.4,-4]);
  assert.equal(fictional.rotation.y,.1);
  assert.deepEqual(apparition,[3,.4,-4,.1,7,'wave',560]);
  replay.setFrame({...base, clipId:2, at:250, actors:[]});
  assert.equal(fictional.visible,false,'the detached model is not visible outside captured moments');
  replay.dispose();
  assert.equal(scene.children.length,0,'leaving review does not retain the fictional actor');
});

test('replay draw scopes accepted prop visibility and transforms and restores live state after renderer errors', async () => {
  const {withOperatorsPropView}=await import('../operators-prop-view.js');
  const sofa=new Scene(), other=new Scene();
  sofa.position.set(7,1,3);
  other.position.set(9,1,2);
  const mesh=id=>({sofa,other})[id];
  const frame={propTrack:true,objects:[['sofa',[1,2,3],[0,0,0,1]]],objectIds:['sofa']};
  assert.throws(()=>withOperatorsPropView(frame,mesh,()=>{
    assert.deepEqual(sofa.position.toArray(),[1,2,3]);
    assert.equal(sofa.visible,true);
    assert.equal(other.visible,false);
    throw Error('render interrupted');
  },['other','unprepared']),/render interrupted/);
  assert.deepEqual(sofa.position.toArray(),[7,1,3]);
  assert.deepEqual(other.position.toArray(),[9,1,2]);
  assert.equal(other.visible,true);
});
