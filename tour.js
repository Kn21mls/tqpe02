import * as T from 'three';
import {loadSchoolMap} from './school-map.js';
import {createSoloSession} from './solo.js';
import {buildHuntArena} from './hunt-arena.js';
import {createHuntSession} from './hunt.js';
import {createHallMonitor, createMonitorScare, monitorScareDuration, prepareHallMonitor} from './hall-monitor.js';
import {playMonitorScare, playStep, setSchoolAudio, unlockSchoolAudio} from './school-audio.js';
import {createPlayerLegs} from './player-legs.js';
import {DoorSwings,installDoors} from './doors.js';
import {lightInterior,loadSurfaceTextures,finishSurfaces,setInteriorQuality} from './interior.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { computeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
T.Mesh.prototype.raycast=acceleratedRaycast;
const $=id=>document.getElementById(id);
let lighting, player, emoteCamera;
let renderer,camera,scene,map,pending,active=false,paused=false,selected,drag=null;
let dirty=true;
let doors, solo, hunt, huntArena, savedDoors;
let monitorTemplate, monitorScare;
const usesStamina = () => Boolean(solo || hunt);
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
const stick = new T.Vector2();
const joystick = $('joystick');
let stickPointer = null;
let touchCrouch = false;
let nextDoorCheck = 0;

function resetStick() {
  stickPointer = null;
  stick.set(0, 0);
  joystick.firstElementChild.style.transform = '';
}
function moveStick(event) {
  if (event.pointerId !== stickPointer) return;
  const {left, top, width, height} = joystick.getBoundingClientRect();
  const radius = width * .36;
  stick.set((event.clientX - left - width / 2) / radius, (event.clientY - top - height / 2) / radius);
  if (stick.lengthSq() > 1) stick.normalize();
  joystick.firstElementChild.style.transform = 'translate(' + stick.x * radius + 'px,' + stick.y * radius + 'px)';
}
joystick.onpointerdown = event => {
  if (!active || paused || stickPointer !== null) return;
  joystick.setPointerCapture(event.pointerId);
  stickPointer = event.pointerId;
  moveStick(event);
};
joystick.onpointermove = moveStick;
joystick.onpointerup = joystick.onpointercancel = joystick.onlostpointercapture = event => {
  if (event.pointerId === stickPointer) resetStick();
};
$('touch-crouch').onclick = () => {
  if (!active || paused || !usesStamina() || hunt?.finished) return;
  touchCrouch = !touchCrouch;
  $('touch-crouch').setAttribute('aria-pressed', String(touchCrouch));
};
let prefs;
function resize(){ dirty=true;
  const v=$('viewport');if(!renderer||!v.clientWidth)return;
  renderer.setSize(v.clientWidth,v.clientHeight,false);camera.aspect=v.clientWidth/v.clientHeight;camera.updateProjectionMatrix();
}
export function configure(settings){
  prefs=settings;
  setInteriorQuality(prefs.quality);
  updateAudio();
  if(renderer){renderer.setPixelRatio(({low:.65,medium:1,high:1.5})[prefs.quality]||1);camera.fov=Number(prefs.fov);resize();}
}
window.addEventListener('resize',resize);

export function prepare(options = {}) {
  language = options.language || prefs?.language || 'ru';
  pending ??= load().catch(error => { pending = null; throw error; });
  if (options.mode !== 'hunt') return pending;
  return Promise.all([pending, prepareHallMonitor()]).then(([, template]) => { monitorTemplate = template; });
}
async function load(){
  if(!renderer){
    renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'});$('viewport').append(renderer.domElement);
    scene=new T.Scene();scene.background=new T.Color(0xcbd9db);camera=new T.PerspectiveCamera(72,1,.1,350);camera.rotation.order='YXZ';

    player = createPlayerLegs();
    emoteCamera = new T.PerspectiveCamera();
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
function doorAhead() {
  camera.getWorldDirection(doorDirection);
  return doors.get(hit(camera.position, doorDirection, 2.5)?.object);
}
export function useDoor() {
  if (!active || paused || multiplayer || hunt?.finished) return;
  if (hunt?.interact(camera.position)) {
    dirty = true;
    return;
  }
  const hinge = doorAhead();
  if (hinge) doorSwings.toggle(hinge);
}
function hit(p,d,far){ray.set(p,d);ray.far=far;return ray.intersectObjects(meshes,false)[0];}
const standingEye = 1.52;
const crouchingEye = 0.92;
let eye = standingEye;
const velocity = new T.Vector2();
const desired = new T.Vector2();
let jumpBuffer = 0, stamina = 100, exhausted = false, strideDistance = 0;
const emoteFocus = new T.Vector3();
const emoteOffset = new T.Vector3();

function updateAudio() {
  setSchoolAudio(Boolean(active && !paused && prefs?.['school-audio']));
}

function playBotStep(position, chasing = false) {
  const x = position.x - camera.position.x, z = position.z - camera.position.z;
  const range = position.distanceTo(camera.position);
  if (range > 9 || range < .01) return;
  const pan = T.MathUtils.clamp((x * Math.cos(yaw) - z * Math.sin(yaw)) / range, -1, 1);
  const blocked = hit(camera.position, dir.set(x, position.y + 0.2 - camera.position.y, z).normalize(), range - 0.3);
  playStep((1 - range / 9) * (chasing ? (blocked ? .27 : .77) : (blocked ? .17 : .45)), pan);
}

export function playEmote() {
  if (!active || !solo || !grounded || paused) return;
  const feet = emoteFocus.copy(camera.position);
  feet.y -= eye;
  if (solo.startEmote($('emote-choice').value, feet, yaw)) dirty = true;
}

function endMonitorScare(showResult = false) {
  const scare = monitorScare;
  if (!scare) return;
  monitorScare = null;
  scare.view.dispose();
  $('tour').classList.remove('is-monitor-scare');
  if (showResult) scare.onStatus?.(scare.state);
  dirty = true;
}

function reportHunt(state, onStatus) {
  if (state.result !== 'caught' || !prefs.scare || reducedMotion.matches) {
    onStatus?.(state);
    return;
  }
  monitorScare = {view: createMonitorScare(monitorTemplate), time: 0, state, onStatus};
  $('tour').classList.add('is-monitor-scare');
  playMonitorScare();
  dirty = true;
}

function renderFrame() {
  const dancer = solo?.dancer;
  if (!dancer) {
    renderer.render(scene, camera);
    return;
  }
  emoteCamera.copy(camera, false);
  emoteFocus.copy(dancer.position).y += 1.13;
  const cameraPitch = T.MathUtils.clamp(pitch, -.45, .35);
  const distance = 2.8;
  const horizontal = Math.cos(cameraPitch) * distance;
  emoteOffset.set(
    Math.sin(yaw) * horizontal + Math.cos(yaw) * .42,
    .50 - Math.sin(cameraPitch) * distance,
    Math.cos(yaw) * horizontal - Math.sin(yaw) * .42
  );
  const reach = emoteOffset.length();
  emoteOffset.divideScalar(reach);
  const nearest = hit(emoteFocus, emoteOffset, reach);
  emoteCamera.position.copy(emoteFocus).addScaledVector(emoteOffset, Math.max(.08, (nearest?.distance ?? reach) - .14));
  emoteCamera.lookAt(emoteFocus);
  renderer.render(scene, emoteCamera);
}
const bodyRadius=0.175;
// Jumping: vertical speed, ground contact and time in the air (respawn if we fall out of the model).
const gravity=9.8,jumpSpeed=3.7,up=new T.Vector3(0,1,0);
let vy=0,grounded=true,airTime=0;
// Flight bypasses collisions so the model can be inspected from either side of a wall.
let flying=false;
function setFlying(on){flying=on;vy=0;airTime=0;if(!on)grounded=false;$('flyBadge').hidden=!on;$('padDown').hidden=!on;$('padFly').classList.toggle('on',on);dirty=true;}
function look(){dirty=true;camera.rotation.set(pitch,yaw,0,'YXZ');}
function syncPlayer(){
  player.root.visible = !flying && !solo?.dancer;
  player.root.position.copy(camera.position);
  player.root.position.y -= eye;
  player.root.rotation.y = yaw;
}
function spawn(){
  solo?.cancelEmote();
  eye = standingEye;
  velocity.set(0, 0);
  jumpBuffer = strideDistance = 0;
  const v=selected;camera.position.fromArray(v.position);
  const floor=hit(camera.position,down,2.5);if(floor)camera.position.y=floor.point.y+eye;
  const [x,y,z]=v.direction;yaw=Math.atan2(-x,-z);pitch=Math.asin(y);vy=0;grounded=true;airTime=0;if(flying)setFlying(false);look();
  player.reset();syncPlayer();
}
// Give each game clean doors and restore the separate walkthrough on exit.
function closeRoundDoors() {
  savedDoors = {angles: new Map(), swings: new Map(doorSwings.moving)};
  doorSwings.moving.clear();
  for (const hinge of new Set(doors.values())) {
    savedDoors.angles.set(hinge, hinge.rotation.y);
    hinge.rotation.y = 0;
    hinge.updateMatrix();
    hinge.updateMatrixWorld(true);
  }
}
function stopLocalMode() {
  endMonitorScare();
  hunt?.dispose();
  hunt = null;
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
  stopLocalMode();
  stopMultiplayer();
  language = options.language || prefs?.language || 'ru';
  selected = map.spawns.find(spawn => spawn.id === spawnId);
  if (!selected) throw new Error('Unknown spawn ID: ' + spawnId);
  resize();
  if (options.mode === 'solo' || options.mode === 'hunt') closeRoundDoors();
  if (options.mode === 'solo') {
    solo = createSoloSession({scene, hit, onStatus: options.onStatus});
  }
  stamina = 100;
  exhausted = false;
  $('stamina').value = stamina;
  if (options.mode === 'multiplayer') startMultiplayer(options.sendPose);
  spawn();
  if (options.mode === 'hunt') {
    try {
      huntArena ??= buildHuntArena(camera.position.clone().addScaledVector(down, eye), hit);
      hunt = createHuntSession({
        scene, arena: huntArena, hit,
        monitor: createHallMonitor(monitorTemplate),
        onStatus: state => reportHunt(state, options.onStatus),
        onStep: playBotStep,
      });
    } catch (error) {
      stopLocalMode();
      throw error;
    }
  }
  $('padFly').hidden = Boolean(usesStamina() || multiplayer);
  if (multiplayer && options.guest) {
    for (let step = 0; step < 7; step++) move(0.2 * Math.cos(yaw), -0.2 * Math.sin(yaw));
    syncPlayer();
  }
  renderer.render(scene, camera);
  dirty = false;
  active = true;
  paused = false;
  $('pad').hidden = !touch;
  $('touch-crouch').hidden = !usesStamina();
  $('hunt-use').hidden = true;
  $('use-door').hidden = true;
  touchCrouch = false;
  $('touch-crouch').setAttribute('aria-pressed', 'false');
  updateAudio();
  prev = performance.now();
  renderer.setAnimationLoop(frame);
  return selected.name;
}
export function leave() {
  active = false;
  updateAudio();
  stopLocalMode();
  stopMultiplayer();
  $('padFly').hidden = false;
  keys.clear();
  drag = null;
  if (document.pointerLockElement) document.exitPointerLock();
  renderer?.setAnimationLoop(null);
  $('pad').hidden = true;
  resetStick();
  setFlying(false);
}
export function pause() {
  if (!active || hunt?.finished) return;
  paused = true;
  updateAudio();
  keys.clear();
  velocity.set(0, 0);
  jumpBuffer = 0;
  resetStick();
  drag = null;
  if (document.pointerLockElement) document.exitPointerLock();
  $('resume').textContent = (usesStamina() || multiplayer) ? (language === 'en' ? 'Resume game' : 'Продолжить игру') : 'Продолжить прогулку';
  $('resume').hidden = false;
}
export function resume(capture = true) {
  if (hunt?.finished) return;
  paused = false;
  if (prefs['school-audio']) unlockSchoolAudio();
  updateAudio();
  $('resume').hidden = true;
  if (capture) lock();
}
export function elevation() { return camera.position.y; }
$('reset').onclick = () => {
  if (!active || hunt) return;
  $('panel').close();
  spawn();
  resume(false);
};
function lock(){if(!touch&&!document.pointerLockElement){try{renderer.domElement.requestPointerLock?.()?.catch(()=>{});}catch{}}}
document.addEventListener('pointerlockchange',()=>{if(!document.pointerLockElement&&active)pause();});
function rotate(x,y){yaw-=x*.0023;pitch=T.MathUtils.clamp(pitch-y*.0023,-1.48,1.48);look();}
$('viewport').onpointerdown = event => {
  if (!active || paused || hunt?.finished || drag || event.button !== 0) return;
  drag = {id: event.pointerId, x: event.clientX, y: event.clientY};
  event.target.setPointerCapture(event.pointerId);
  if (prefs['school-audio']) unlockSchoolAudio();
  if (event.pointerType !== 'touch') lock();
};
$('viewport').onpointermove = event => {
  if (!drag || drag.id !== event.pointerId || paused || document.pointerLockElement) return;
  rotate(event.clientX - drag.x, event.clientY - drag.y);
  drag.x = event.clientX;
  drag.y = event.clientY;
};
$('viewport').onpointerup = $('viewport').onpointercancel = $('viewport').onlostpointercapture = event => {
  if (drag?.id === event.pointerId) drag = null;
};
document.onmousemove=e=>{if(active&&!paused&&!hunt?.finished&&document.pointerLockElement)rotate(e.movementX,e.movementY);};
const movementKeys = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'ShiftLeft', 'ShiftRight', 'Space', 'KeyC', 'ControlLeft', 'ControlRight'
]);
function pressMovement(key) {
  if (key === 'Space' && !keys.has(key)) jumpBuffer = .13;
  keys.add(key);
}
window.addEventListener('keydown', event => {
  if (monitorScare && event.code === 'Escape') {
    event.preventDefault();
    endMonitorScare(true);
    return;
  }
  if (!active || paused || hunt?.finished || $('panel').open || event.target instanceof HTMLSelectElement) return;
  const key = event.code;
  if (key === 'Escape') return pause();
  if (movementKeys.has(key)) {
    event.preventDefault();
    pressMovement(key);
  }
  if (event.repeat) return;
  if (key === 'KeyE') useDoor();
  if (key === 'KeyG') throwPlane();
  if (key === 'KeyB') playEmote();
  if (key === 'KeyF' && !usesStamina() && !multiplayer) setFlying(!flying);
});
window.addEventListener('keyup', event => keys.delete(event.code));
window.addEventListener('blur', () => { if (active) pause(); });
$('padFly').onpointerdown = event => {
  event.preventDefault();
  if (active && !paused && !usesStamina() && !multiplayer) setFlying(!flying);
};
for (const button of document.querySelectorAll('#pad [data-key]')) {
  button.onpointerdown = event => {
    event.preventDefault();
    if (!active || paused) return;
    button.setPointerCapture(event.pointerId);
    pressMovement(button.dataset.key);
  };
  button.onpointerup = button.onpointercancel = button.onlostpointercapture = () => keys.delete(button.dataset.key);
}
function move(dx,dz){
  const p=camera.position,dist=Math.hypot(dx,dz);if(!dist)return;
  if(flying){p.x+=dx;p.z+=dz;dirty=true;return;}
  dir.set(dx/dist,0,dz/dist);
  for(const height of [-eye+.38,.055]){origin.copy(p);origin.y+=height;if(hit(origin,dir,dist+bodyRadius))return;}
  origin.set(p.x+dx,p.y-eye+.32,p.z+dz);
  if (grounded) {
    const floor = hit(origin, down, .88);
    if (floor && (!hunt || hunt.contains(origin.x, origin.z, floor.point.y))) {
      p.set(origin.x, floor.point.y + eye, origin.z);
      dirty = true;
    }
    return;
  }
  // In the air: allow the step only above solid ground, so a jump never carries you off a gallery.
  const floor = hit(origin, down, 1.7);
  if (floor && (!hunt || hunt.contains(origin.x, origin.z, floor.point.y))) {
    p.x = origin.x; p.z = origin.z; dirty = true;
  }
}
function vertical(dt,sprint){
  const p=camera.position;
  if(flying){
    const v=Number(keys.has('Space'))-Number(keys.has('KeyC'));if(!v)return;
    p.y+=v*(sprint?10:2.8)*dt;dirty=true;
    return;
  }
  if (jumpBuffer > 0 && grounded) {
    vy = eye < 1.18 ? 2.7 : jumpSpeed;
    jumpBuffer = 0;
    grounded = false;
    airTime = 0;
  }
  jumpBuffer = Math.max(0, jumpBuffer - dt);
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
function updateMovement(dt) {
  const forward = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown')) - stick.y;
  const strafe = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft')) + stick.x;
  const sprintHeld = keys.has('ShiftLeft') || keys.has('ShiftRight') || (usesStamina() && stick.lengthSq() > .91);
  const moving = Boolean(forward || strafe);
  const crouched = usesStamina() && (touchCrouch || keys.has('KeyC') || keys.has('ControlLeft') || keys.has('ControlRight'));
  if (usesStamina()) {
    const targetEye = crouched ? crouchingEye : standingEye;
    const nextEye = T.MathUtils.damp(eye, targetEye, 14, dt);
    const rise = nextEye - eye;
    if (Math.abs(rise) > .001 && (rise < 0 || !hit(camera.position, up, rise + .15))) {
      camera.position.y += rise;
      eye = nextEye;
      dirty = true;
    }
  }
  const sprint = sprintHeld && !crouched && (!usesStamina() || !exhausted);
  const speed = flying ? (sprint ? 14 : 3.5) : crouched ? 1.55 : sprint ? 5 : 2.8;
  const size = speed / Math.max(1, Math.hypot(forward, strafe));
  desired.set(strafe * Math.cos(yaw) - forward * Math.sin(yaw), -strafe * Math.sin(yaw) - forward * Math.cos(yaw)).multiplyScalar(size);
  velocity.lerp(desired, 1 - Math.exp(-dt * (flying || grounded ? moving ? 19 : 24 : 5)));
  if (!moving && velocity.lengthSq() < .001) velocity.set(0, 0);
  const beforeX = camera.position.x, beforeZ = camera.position.z;
  const wasGrounded = grounded;
  move(velocity.x * dt, 0);
  move(0, velocity.y * dt);
  const dx = camera.position.x - beforeX, dz = camera.position.z - beforeZ;
  const distance = Math.hypot(dx, dz);
  if (!grounded || flying || distance || jumpBuffer > 0) vertical(dt, sprint);
  if (usesStamina()) {
    stamina = T.MathUtils.clamp(stamina + (sprint && distance > .003 ? -23 : 17) * dt, 0, 100);
    if (stamina <= 0) exhausted = true;
    if (stamina >= 27) exhausted = false;
    const displayed = Math.round(stamina);
    if ($('stamina').value !== displayed) $('stamina').value = displayed;
  }
  if (!flying) {
    if (grounded && !wasGrounded) {
      playStep(.95);
      strideDistance = 0;
    } else if (grounded && distance > 0) {
      strideDistance += distance;
      if (strideDistance >= (sprint ? .88 : .68)) {
        playStep(crouched ? .34 : sprint ? .96 : .69);
        strideDistance = 0;
      }
    }
    const forwardTravel = grounded ? -dx * Math.sin(yaw) - dz * Math.cos(yaw) : 0;
    const sideTravel = grounded ? dx * Math.cos(yaw) - dz * Math.sin(yaw) : 0;
    if (player.update(dt, forwardTravel, sideTravel, sprint)) dirty = true;
  }
}

function frame(time) {
  const clockDelta = Math.min(Math.max(0, (time - prev) / 1000), .25);
  const dt = Math.min(clockDelta, .05);
  prev = time;
  if (!paused && !hunt?.finished) {
    if (doorSwings.update(dt, reducedMotion.matches)) dirty = true;
    updateMovement(dt);
    if (touch && !multiplayer && time >= nextDoorCheck) {
      nextDoorCheck = time + 100;
      const task = hunt?.actionAt(camera.position);
      $('hunt-use').hidden = !task;
      $('use-door').hidden = Boolean(task) || !doorAhead();
    }
    if (solo) {
      camera.updateMatrixWorld();
      if (solo.update(dt, camera, eye, playBotStep)) dirty = true;
    }
    if (hunt) {
      if (hunt.update(dt, clockDelta, camera.position, eye, velocity.length(), yaw)) dirty = true;
      if (hunt.finished) {
        $('pad').hidden = true;
        if (document.pointerLockElement) document.exitPointerLock();
      }
    }
    const dancer = solo?.dancer;
    if (dancer) {
      dancer.position.copy(camera.position).y -= eye;
      dancer.rotation.y = yaw;
    }
    syncPlayer();
  }
  if (multiplayer) updateMultiplayer(time, dt);
  if (monitorScare) {
    monitorScare.time += clockDelta;
    if (monitorScare.time >= monitorScareDuration) endMonitorScare(true);
    else {
      monitorScare.view.render(renderer, camera.aspect, monitorScare.time / monitorScareDuration);
      return;
    }
  }
  if (dirty) {
    renderFrame();
    dirty = false;
  }
  frames++;
  if (time - last > 650) {
    $('fps').textContent = Math.round(frames * 1000 / (time - last)) + ' FPS';
    last = time;
    frames = 0;
  }
}
