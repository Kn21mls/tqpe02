import * as T from 'three';
import {loadSchoolMap} from './school-map.js';
import {createSoloSession} from './solo.js';
import {createPlayerLegs} from './player-legs.js';
import {DoorSwings,installDoors} from './doors.js';
import {lightInterior,loadSurfaceTextures,finishSurfaces,setInteriorQuality} from './interior.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { computeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
T.Mesh.prototype.raycast=acceleratedRaycast;
const $=id=>document.getElementById(id);
let lighting, player;
let renderer,camera,scene,map,pending,active=false,paused=false,selected,drag=null;
let dirty=true;
let doors, solo, savedDoors;
let multiplayer;
const remoteTarget = new T.Vector3();

export function remotePose(pose) {
  if (!multiplayer) return;
  const avatar = multiplayer.avatar;
  if (pose) {
    remoteTarget.fromArray(pose);
    if (!avatar.visible) avatar.position.copy(remoteTarget);
  }
  avatar.visible = Boolean(pose);
  dirty = true;
}

function startMultiplayer(sendPose) {
  const geometry = new T.CapsuleGeometry(0.2, 1.1, 4, 8);
  geometry.translate(0, 0.75, 0);
  const avatar = new T.Mesh(geometry, new T.MeshBasicMaterial({color: 0x929292}));
  avatar.visible = false;
  scene.add(avatar);
  multiplayer = {avatar, sendPose, lastSent: -Infinity};
}

function stopMultiplayer() {
  if (!multiplayer) return;
  const {avatar} = multiplayer;
  scene.remove(avatar);
  avatar.geometry.dispose();
  avatar.material.dispose();
  multiplayer = null;
}

function updateMultiplayer(time, dt) {
  const {avatar, lastSent, sendPose} = multiplayer;
  if (time - lastSent >= 100) {
    multiplayer.lastSent = time;
    const {x, y, z} = camera.position;
    sendPose([x, y - eye, z]);
  }
  if (avatar.visible && avatar.position.distanceToSquared(remoteTarget) > 0.000001) {
    avatar.position.lerp(remoteTarget, 1 - Math.exp(-dt * 18));
    dirty = true;
  }
}
let language = 'ru';
const doorSwings = new DoorSwings();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const doorDirection=new T.Vector3();
let yaw=0,pitch=0,prev=0,frames=0,last=0;
const keys=new Set(),meshes=[],ray=new T.Raycaster(),origin=new T.Vector3(),dir=new T.Vector3(),down=new T.Vector3(0,-1,0);
ray.firstHitOnly=true;
const touch=matchMedia('(pointer:coarse)').matches;
let prefs;
function resize(){ dirty=true;
  const v=$('viewport');if(!renderer||!v.clientWidth)return;
  renderer.setSize(v.clientWidth,v.clientHeight,false);camera.aspect=v.clientWidth/v.clientHeight;camera.updateProjectionMatrix();
}
export function configure(settings){
  prefs=settings;
  setInteriorQuality(prefs.quality);
  if(renderer){renderer.setPixelRatio(({low:.65,medium:1,high:1.5})[prefs.quality]||1);camera.fov=Number(prefs.fov);resize();}
}
window.addEventListener('resize',resize);

export function prepare(options = {}) {
  language = options.language || prefs?.language || 'ru';
  pending ??= load().catch(error => { pending = null; throw error; });
  return pending;
}
async function load(){
  if(!renderer){
    renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'});$('viewport').append(renderer.domElement);
    scene=new T.Scene();scene.background=new T.Color(0xcbd9db);camera=new T.PerspectiveCamera(72,1,.1,350);camera.rotation.order='YXZ';

    player = createPlayerLegs();
    scene.add(camera, player.root);configure(prefs);
  }
  map = await loadSchoolMap();
  const [g,bake]=await Promise.all([
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(map.geometry.url, e=>{
      if (!e.total) return;
      const fraction = Math.min(1, e.loaded / e.total);
      $('load-meter').value = fraction;
      $('resume').textContent = fraction < 1
        ? (language === 'en' ? 'Loading · ' : 'Загрузка · ') + Math.round(fraction * 100) + '%'
        : (language === 'en' ? 'Preparing 3D scene…' : 'Подготовка 3D-сцены…');
    }),
    loadSurfaceTextures(renderer),
    lighting ??= lightInterior(renderer,scene).catch(e=>{ lighting=null; throw e; }),
  ]);
  finishSurfaces(g.scene,renderer,bake);doors=installDoors(g.scene);scene.add(g.scene);g.scene.updateMatrixWorld(true);
  g.scene.traverse(m=>{m.matrixAutoUpdate=false;if(m.isMesh){if(!m.geometry.boundsTree)computeBoundsTree.call(m.geometry);meshes.push(m);}});
}
export function throwPlane() {
  if (!active || paused || !solo) return;
  camera.getWorldDirection(doorDirection);
  solo.throwPlane(camera.position, doorDirection);
  dirty = true;
}
export function useDoor(){
  if (!active || paused || multiplayer) return;
  camera.getWorldDirection(doorDirection);
  const result=hit(camera.position,doorDirection,2.5);
  const hinge=doors.get(result?.object);
  if (hinge) doorSwings.toggle(hinge);
}
function hit(p,d,far){ray.set(p,d);ray.far=far;return ray.intersectObjects(meshes,false)[0];}
const eye=1.24;
const bodyRadius=0.175;
// Jumping: vertical speed, ground contact and time in the air (respawn if we fall out of the model).
const gravity=9.8,jumpSpeed=3.7,up=new T.Vector3(0,1,0);
let vy=0,grounded=true,airTime=0;
// Flight bypasses collisions so the model can be inspected from either side of a wall.
let flying=false;
function setFlying(on){flying=on;vy=0;airTime=0;if(!on)grounded=false;$('flyBadge').hidden=!on;$('padDown').hidden=!on;$('padFly').classList.toggle('on',on);dirty=true;}
function look(){dirty=true;camera.rotation.set(pitch,yaw,0,'YXZ');}
function syncPlayer(){
  player.root.visible = !flying;
  player.root.position.copy(camera.position);
  player.root.position.y -= eye;
  player.root.rotation.y = yaw;
}
function spawn(){
  const v=selected;camera.position.fromArray(v.position);
  const floor=hit(camera.position,down,2.5);if(floor)camera.position.y=floor.point.y+eye;
  const [x,y,z]=v.direction;yaw=Math.atan2(-x,-z);pitch=Math.asin(y);vy=0;grounded=true;airTime=0;if(flying)setFlying(false);look();
  player.reset();syncPlayer();
}
// Give each game clean doors and restore the separate walkthrough on exit.
function startSolo(options) {
  savedDoors = {angles: new Map(), swings: new Map(doorSwings.moving)};
  doorSwings.moving.clear();
  for (const hinge of new Set(doors.values())) {
    savedDoors.angles.set(hinge, hinge.rotation.y);
    hinge.rotation.y = 0;
    hinge.updateMatrix();
    hinge.updateMatrixWorld(true);
  }
  solo = createSoloSession({scene, views: map.spawns, entry: selected.id, hit, onStatus: options.onStatus});
}
function stopSolo() {
  solo?.dispose();
  solo = null;
  if (!savedDoors) return;
  for (const [hinge, angle] of savedDoors.angles) {
    hinge.rotation.y = angle;
    hinge.updateMatrix();
    hinge.updateMatrixWorld(true);
  }
  doorSwings.moving = savedDoors.swings;
  savedDoors = null;
}
export function enter(spawnId = map.defaultSpawnId, options = {}) {
  stopSolo();
  stopMultiplayer();
  language = options.language || prefs?.language || 'ru';
  selected = map.spawns.find(spawn => spawn.id === spawnId);
  if (!selected) throw new Error('Unknown spawn ID: ' + spawnId);
  resize();
  if (options.mode === 'solo') startSolo(options);
  if (options.mode === 'multiplayer') startMultiplayer(options.sendPose);
  $('padFly').hidden = Boolean(solo || multiplayer);
  spawn();
  if (multiplayer && options.guest) {
    for (let step = 0; step < 7; step++) move(0.2 * Math.cos(yaw), -0.2 * Math.sin(yaw));
    syncPlayer();
  }
  renderer.render(scene, camera);
  dirty = false;
  active = true;
  paused = false;
  $('pad').hidden = !touch;
  prev = performance.now();
  renderer.setAnimationLoop(frame);
  return selected.name;
}
export function leave() {
  active = false;
  stopSolo();
  stopMultiplayer();
  $('padFly').hidden = false;
  keys.clear();
  drag = null;
  if (document.pointerLockElement) document.exitPointerLock();
  renderer?.setAnimationLoop(null);
  $('pad').hidden = true;
  setFlying(false);
}
export function pause() {
  if (!active) return;
  paused = true;
  keys.clear();
  drag = null;
  if (document.pointerLockElement) document.exitPointerLock();
  $('resume').textContent = (solo || multiplayer) ? (language === 'en' ? 'Resume game' : 'Продолжить игру') : 'Продолжить прогулку';
  $('resume').hidden = false;
}
export function resume() {
  paused = false;
  $('resume').hidden = true;
  lock();
}
export function elevation() { return camera.position.y; }
$('reset').onclick=()=>{if(active)spawn();};
function lock(){if(!touch&&!document.pointerLockElement){try{renderer.domElement.requestPointerLock?.()?.catch(()=>{});}catch{}}}
document.addEventListener('pointerlockchange',()=>{if(!document.pointerLockElement&&active)pause();});
function rotate(x,y){yaw-=x*.0023;pitch=T.MathUtils.clamp(pitch-y*.0023,-1.48,1.48);look();}
$('viewport').onpointerdown=e=>{if(!active||paused)return;drag=[e.clientX,e.clientY];e.target.setPointerCapture(e.pointerId);lock();};
$('viewport').onpointermove=e=>{if(drag&&!paused&&!document.pointerLockElement){rotate(e.clientX-drag[0],e.clientY-drag[1]);drag=[e.clientX,e.clientY];}};
$('viewport').onpointerup=$('viewport').onpointercancel=()=>drag=null;
document.onmousemove=e=>{if(active&&!paused&&document.pointerLockElement)rotate(e.movementX,e.movementY);};
window.addEventListener('keydown',e=>{if(!active||paused||$('panel').open)return;if(e.code==='Escape'){pause();return;}if(e.code==='KeyE'){e.preventDefault();if(!e.repeat)useDoor();return;}if(e.code==='KeyG'&&solo){e.preventDefault();if(!e.repeat)throwPlane();return;}if(e.code==='KeyF'&&!solo&&!multiplayer){e.preventDefault();if(!e.repeat)setFlying(!flying);return;}if(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight','Space','KeyC'].includes(e.code)){e.preventDefault();keys.add(e.code);}});
window.addEventListener('keyup',e=>keys.delete(e.code));window.addEventListener('blur',()=>{if(active)pause();});
$('padFly').onpointerdown=e=>{e.preventDefault();if(active&&!paused&&!solo&&!multiplayer)setFlying(!flying);};
for(const b of $('pad').querySelectorAll('[data-key]')){b.onpointerdown=e=>{e.preventDefault();b.setPointerCapture(e.pointerId);keys.add(b.dataset.key);};b.onpointerup=b.onpointercancel=()=>keys.delete(b.dataset.key);}
function move(dx,dz){
  const p=camera.position,dist=Math.hypot(dx,dz);if(!dist)return;
  if(flying){p.x+=dx;p.z+=dz;dirty=true;return;}
  dir.set(dx/dist,0,dz/dist);
  for(const height of [-eye+.38,.055]){origin.copy(p);origin.y+=height;if(hit(origin,dir,dist+bodyRadius))return;}
  origin.set(p.x+dx,p.y-eye+.32,p.z+dz);
  if(grounded){const floor=hit(origin,down,.88);if(floor){p.set(origin.x,floor.point.y+eye,origin.z);dirty=true;}return;}
  // In the air: allow the step only above solid ground, so a jump never carries you off a gallery.
  if(hit(origin,down,1.7)){p.x=origin.x;p.z=origin.z;dirty=true;}
}
function vertical(dt,sprint){
  const p=camera.position;
  if(flying){
    const v=Number(keys.has('Space'))-Number(keys.has('KeyC'));if(!v)return;
    p.y+=v*(sprint?10:2.8)*dt;dirty=true;
    return;
  }
  if(keys.has('Space')&&grounded){vy=jumpSpeed;grounded=false;airTime=0;}
  if(grounded){
    origin.set(p.x,p.y-eye+.32,p.z);
    if(!hit(origin,down,.88)){grounded=false;vy=0;airTime=0;}
    return;
  }
  airTime+=dt;vy-=gravity*dt;const dy=vy*dt;dirty=true;
  if(dy>0){origin.copy(p);if(hit(origin,up,dy+.12))vy=0;else p.y+=dy;return;}
  origin.set(p.x,p.y-eye+.05,p.z);const floor=hit(origin,down,-dy+.06);
  if(floor){p.y=floor.point.y+eye;vy=0;grounded=true;}
  else{p.y+=dy;if(airTime>4)spawn();}
}
function frame(time){
  const dt=Math.min((time-prev)/1000,.05);prev=time;
  if(!paused){
    if (doorSwings.update(dt, reducedMotion.matches)) dirty = true;
    const f=Number(keys.has('KeyW')||keys.has('ArrowUp'))-Number(keys.has('KeyS')||keys.has('ArrowDown'));
    const s=Number(keys.has('KeyD')||keys.has('ArrowRight'))-Number(keys.has('KeyA')||keys.has('ArrowLeft'));
    const sprint=keys.has('ShiftLeft')||keys.has('ShiftRight');
    const step=(sprint?(flying?14:4.5):(flying?3.5:2.6))*dt/(Math.hypot(f,s)||1);
    const oldX = camera.position.x, oldZ = camera.position.z;
    move((s*Math.cos(yaw)-f*Math.sin(yaw))*step,0);move(0,(-s*Math.sin(yaw)-f*Math.cos(yaw))*step);
    const dx = camera.position.x - oldX, dz = camera.position.z - oldZ;
    if (!grounded || flying || f || s || keys.has('Space')) vertical(dt,sprint);
    if (!flying) {
      const forward = grounded ? -dx * Math.sin(yaw) - dz * Math.cos(yaw) : 0;
      const right = grounded ? dx * Math.cos(yaw) - dz * Math.sin(yaw) : 0;
      if (player.update(dt, forward, right, sprint)) dirty = true;
    }
    syncPlayer();
    if (solo?.update(dt)) dirty = true;
  }
  if (multiplayer) updateMultiplayer(time, dt);
  if(dirty){renderer.render(scene,camera);dirty=false;}frames++;if(time-last>650){$('fps').textContent=Math.round(frames*1000/(time-last))+' FPS';last=time;frames=0;}
}
