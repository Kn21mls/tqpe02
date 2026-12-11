import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, HemisphereLight, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, Vector4} from 'three';
import {canUseLightLab,createSchoolLightLab,lightLabMap,lightLabModes,lightLabViews,powerUnderCue,requestedLightLab} from '../school-light-lab.js';

test('lighting lab needs explicit owner loopback, pinned geometry, Solo Free Play and non-Potato', () => {
  assert.deepEqual(lightLabModes, ['baseline','locker-baked','baked','fluorescent','liminal','analog']);
  for (const name of lightLabModes) {
    const query = '?schoolLightLab=' + name;
    for (const host of ['localhost','127.0.0.1','[::1]']) assert.equal(requestedLightLab(host,query),name);
    for (const host of ['production.example','127.0.0.1.other','192.168.1.2']) assert.equal(requestedLightLab(host,query),null);
    assert.equal(canUseLightLab(name,lightLabMap,true,null,'low'),true);
    assert.equal(canUseLightLab(name,'other-map',true,null,'low'),false);
    assert.equal(canUseLightLab(name,lightLabMap,false,null,'low'),false);
    assert.equal(canUseLightLab(name,lightLabMap,true,{},'low'),false);
    assert.equal(canUseLightLab(name,lightLabMap,true,null,'potato'),false);
  }
  assert.equal(requestedLightLab('localhost','?lightingProbe=fluorescent'),null,'previous unaccepted experiment stays separate');
  assert.equal(requestedLightLab('localhost','?schoolLightLab=__proto__'),null);
  assert.equal(canUseLightLab(null,lightLabMap,true,null,'low'),false);
});

test('real emitters fade only for a matching same-floor corridor switch-off', () => {
  const source = {position:[10,4.945,20]};
  assert.equal(powerUnderCue(source,60,[new Vector4(10,5,20,1)]),0);
  assert.equal(powerUnderCue(source,60,[new Vector4(10,5,20,.5)]),30);
  assert.equal(powerUnderCue(source,60,[new Vector4(10,2,20,1)]),60);
  assert.equal(powerUnderCue(source,60,[new Vector4(11,5,20,1)]),60);
});

test('three spatial schemes use real shadowed emitters and restore default scene flags', () => {
  const scene = new Scene(), renderer = {shadowMap:{enabled:false}};
  const bounce = new HemisphereLight(0xffffff,0xffffff,.17);
  const material = new MeshStandardMaterial(), glass = new MeshStandardMaterial({transparent:true});
  const desk = new Mesh(new BoxGeometry(),material), window = new Mesh(new BoxGeometry(),glass);
  scene.add(bounce,desk,window);
  const lab = createSchoolLightLab(scene,renderer,scene);
  const camera = new PerspectiveCamera();
  camera.position.fromArray(lightLabViews.corridor.position);
  const lights = scene.children.filter(o => o.isSpotLight);
  assert.equal(lights.length,2);
  assert.deepEqual(lab.configure(camera,'baseline'),{region:null,spots:0,shadowResolution:0});
  assert.deepEqual(lab.configure(camera,'fluorescent'),{region:'corridor',spots:2,shadowResolution:512});
  assert.ok(lights.every(o => o.decay === 2 && o.castShadow && o.visible));
  assert.equal(desk.castShadow,true);
  assert.equal(window.castShadow,false);
  const a = lights[0].target.position.clone();
  assert.equal(lab.configure(camera,'liminal').spots,1);
  assert.ok(!lights[0].target.position.equals(a),'contrast changes spatial beam, not just RGB');
  assert.equal(lab.configure(camera,'analog').spots,2);
  assert.ok(lights[1].color.b < lights[1].color.r,'warm accent is local to one source');
  assert.equal(lab.configure(camera,'fluorescent',{off:0}).spots,1);
  camera.position.set(0,0,0);
  assert.deepEqual(lab.configure(camera,'liminal'),{region:null,spots:0,shadowResolution:0});
  assert.equal(renderer.shadowMap.enabled,false);
  assert.equal(desk.castShadow,false);
  assert.equal(desk.receiveShadow,false);
  assert.equal(bounce.intensity,.17);
});

test('static depth leaves shadow flags untouched and never bleeds outside the corridor', async () => {
  const scene = new Scene(), renderer = {shadowMap:{enabled:false}};
  let loads = 0;
  const material = new MeshStandardMaterial();
  const mesh = new Mesh(new BoxGeometry(),material);
  scene.add(mesh);
  const lab = createSchoolLightLab(scene,renderer,scene,{baked:true,loadDepth:async () => { loads++; return {}; }});
  const camera = new PerspectiveCamera();
  camera.position.fromArray(lightLabViews.corridor.position);
  assert.equal(lab.configure(camera,'baked').bakedActive,false);
  await Promise.resolve();
  assert.deepEqual(lab.configure(camera,'baked'),{region:'corridor',spots:0,shadowResolution:0,bakedActive:true});
  assert.equal(loads,1);
  assert.equal(mesh.castShadow,false);
  assert.equal(renderer.shadowMap.enabled,false);
  assert.equal(lab.configure(camera,'baked',{zone:'atrium'}).bakedActive,false);
  assert.equal(lab.configure(camera,'baseline').region,null);
});

test('locker lights stay attached to world surfaces when the view crosses the prior cutoff', async () => {
  const scene=new Scene(), renderer={shadowMap:{enabled:false}};
  const camera=new PerspectiveCamera();
  camera.position.fromArray(lightLabViews.locker.position);
  const material = new MeshStandardMaterial();
  const desk = new Mesh(new BoxGeometry(), material);
  scene.add(desk);
  let loads = 0;
  const lab=createSchoolLightLab(scene,renderer,scene,{locker:true,loadLocker:async()=>{ loads++; return {}; }});
  const shader = {uniforms:{},vertexShader:'#include <project_vertex>',fragmentShader:'#include <aomap_fragment>'};
  material.onBeforeCompile(shader, renderer);
  const uniform = shader.uniforms.llLockerPower.value;
  assert.match(shader.fragmentShader,/float mask=llLockerMask\(lightLabPosition\)/);
  assert.equal(lab.configure(camera,'locker-baked').bakedActive,false);
  await Promise.resolve();
  assert.deepEqual(lab.configure(camera,'locker-baked'),{region:'locker',spots:0,shadowResolution:0,bakedActive:true});
  assert.equal(lab.configure(camera,'locker-baked',{zone:'classroom'}).bakedActive,false);
  const cameraAt = w=>camera.position.set((w+31.75)*Math.SQRT1_2,5.2,(w-31.75)*Math.SQRT1_2);
  cameraAt(87.84);
  assert.equal(lab.configure(camera,'locker-baked').bakedActive,true);
  const before = uniform.toArray();
  cameraAt(87.86);
  assert.ok(before.every(power=>power>0));
  assert.equal(lab.configure(camera,'locker-baked').bakedActive,true);
  assert.deepEqual(uniform.toArray(), before);
  assert.equal(lab.configure(camera,'locker-baked',{off:1}).bakedActive,true);
  assert.deepEqual(uniform.toArray(), [before[0],0,before[2]]);
  assert.equal(lab.configure(camera,'baseline').region,null);
  assert.deepEqual(uniform.toArray(), [0,0,0]);
  assert.equal(loads,1);
  assert.equal(renderer.shadowMap.enabled,false);
});

test('a different lab mode does not fetch or initialize locker depth', () => {
  const scene=new Scene(), renderer={shadowMap:{enabled:false}};
  const material=new MeshStandardMaterial();
  scene.add(new Mesh(new BoxGeometry(), material));
  let touched=false;
  const lab=createSchoolLightLab(scene,renderer,scene,{loadLocker:async()=>{touched=true;}});
  const shader={uniforms:{},vertexShader:'#include <project_vertex>',fragmentShader:'#include <aomap_fragment>'};
  material.onBeforeCompile(shader,renderer);
  assert.equal(touched,false);
  assert.equal(shader.uniforms.llLockerDepth,undefined);
  assert.equal(lab.configure(new PerspectiveCamera(),'locker-baked').bakedActive,false);
});
