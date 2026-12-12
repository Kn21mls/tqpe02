import assert from 'node:assert/strict';
import test from 'node:test';
import {cameraStagger} from '../camera-stagger.js';

test('reduced motion disables render-only stagger roll, dip, and monitor bob', () => {
  assert.deepEqual(cameraStagger(1.11, .8, {reducedMotion: true}), {roll: 0, y: 0});
  assert.deepEqual(cameraStagger(1.11, .8, {reducedMotion: true, monitorBob: .023}), {roll: 0, y: 0});
});

test('stagger preserves default roll and dip and the existing bob/flying precedence', () => {
  const time = 1.11, strength = .8;
  const roll = Math.sin((1.2 - time) * 22) * time * .16 * strength;
  const y = -time * .42 * strength;
  assert.deepEqual(cameraStagger(time, strength), {roll, y});
  assert.deepEqual(cameraStagger(time, strength, {monitorBob: 0}), {roll, y: 0});
  assert.deepEqual(cameraStagger(time, strength, {monitorBob: .023}), {roll, y: .023});
  assert.deepEqual(cameraStagger(time, strength, {flying: true, monitorBob: .023}), {roll, y: 0});
  assert.deepEqual(cameraStagger(0, strength), {roll: 0, y: 0});
});

test('get-up stays near the standing eye, without upward bypass or reduced-motion glide', async () => {
  const {Vector3}=await import('three');
  const {prepareRecoveryCameraOffset}=await import('../camera-stagger.js');
  const out=new Vector3(), normal=new Vector3(10,2,-6), fallen=new Vector3(14,0,-3);
  assert.equal(prepareRecoveryCameraOffset(out,fallen,normal),out);
  assert.ok(Math.abs(Math.hypot(out.x,out.z)-.18)<1e-12);
  assert.equal(out.y,-.62);
  assert.deepEqual(fallen.toArray(),[14,0,-3]);
  assert.deepEqual(prepareRecoveryCameraOffset(out,new Vector3(10,4,-6),normal).toArray(),[0,0,0]);
  assert.deepEqual(prepareRecoveryCameraOffset(out,fallen,normal,true).toArray(),[0,0,0]);
});

test('actual one-sided geometry cancels recovery from either side without moving the original eye',async()=>{
  const {Mesh, MeshBasicMaterial, PlaneGeometry, Raycaster, Vector3}=await import('three');
  const {keepRecoveryCameraClear}=await import('../camera-stagger.js');
  const wall=new Mesh(new PlaneGeometry(2,2),new MeshBasicMaterial()), raycast=new Raycaster();
  wall.position.set(0,1.4,-.09); wall.updateMatrixWorld(true);
  const ray=new Vector3(), end=new Vector3(), eye=new Vector3(0,1.62,0);
  const cast=(origin,dir,far)=>{raycast.set(origin,dir);raycast.far=far;return raycast.intersectObject(wall)[0];};
  for(const rotation of [0,Math.PI]) {
    wall.rotation.y=rotation; wall.updateMatrixWorld(true);
    const offset=new Vector3(0,-.25,-.18);
    assert.equal(keepRecoveryCameraClear(eye,offset,ray,end,cast,false),false);
    assert.equal(offset.length(),0);
    assert.deepEqual(eye.toArray(),[0,1.62,0]);
  }
  wall.position.x=3; wall.updateMatrixWorld(true);
  const open=new Vector3(0,-.25,-.18);
  assert.equal(keepRecoveryCameraClear(eye,open,ray,end,cast,false),true);
  assert.deepEqual(open.toArray(),[0,-.25,-.18]);
  assert.equal(keepRecoveryCameraClear(eye,open,ray,end,()=>assert.fail('no hit test under reduced motion'),true),false);
  assert.equal(open.length(),0);
});

test('stride follows displacement, absorbs stair rises, and returns to rest', async()=>{
  const {createStrideCamera}=await import('../camera-stagger.js');
  for(const rate of [30,60,120]){
    const camera=createStrideCamera();
    for(let i=0;i<rate;i++){
      camera.update(1/rate,4/rate,.4/rate,i===4?.15:0,true,i===6,true,false);
      assert.ok(camera.y<=0 && camera.y>=-.052 && Math.abs(camera.roll)<.007);
    }
    for(let i=0;i<rate;i++) camera.update(1/rate,0,0,0,true,false,false,false);
    assert.equal(camera.y,0);
    assert.equal(camera.roll,0);
    camera.update(1/rate,0,0,0,true,true,false,false);
    assert.ok(camera.y<-.03);
    camera.reset();
    assert.equal(camera.y,0);
  }
});
