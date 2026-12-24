import {createStudentContact} from './student-contact.js';
import {finishStudent} from './student-finish.js';
import {lightSchoolMaterial} from './school-field.js';
import {createContactShadow} from './contact-shadow.js';
import {AnimationClip, AnimationMixer, Color, LoadingManager, LoopOnce, LoopRepeat, MathUtils, TextureLoader, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {createGripArmIK} from './grip-arm-ik.js';
import {loadModel} from './rc07-transfer.js';
import {crouchRate, isGroundedCrouch, withGroundedCrouch} from './student-crouch.js';

// The skinned NIS student (tools/student) shares locomotion, emotes and grounded poses.
export const studentModelURL = 'characters/student-v3.glb';

let pending, unknownPending;
export function prepareUnknownStudentModel() {
  if (!unknownPending) {
    const manager = new LoadingManager();
    const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
    // The game's CSP permits embedded images via img, not fetch(blob:).
    loader.register(parser => {
      if (parser.json.images?.some(image => image.uri) || parser.json.buffers?.some(buffer => buffer.uri)) {
        throw new Error('Unknown Student must use embedded assets');
      }
      parser.textureLoader = new TextureLoader(manager);
      return {name:'UnknownStudentEmbeddedImages'};
    });
    unknownPending = loadModel(loader, 'characters/unknown-student-noir-v1.glb').then(gltf => {
      let hasTie = false, hasCrest = false, missingMap = false;
      gltf.scene.traverse(part => {
        if (!part.isMesh) return;
        missingMap ||= !part.material?.map;
        hasTie ||= part.material?.name === 'NIS • navy and wine silk';
        hasCrest ||= part.material?.name === 'NIS • embroidered cloth';
      });
      if (missingMap || !hasTie || !hasCrest) throw new Error('Unknown Student uniform textures are incomplete');
      return gltf;
    }).catch(error => { unknownPending = null; throw error; });
  }
  return unknownPending;
}
export function prepareStudentModel() {
  pending ??= loadModel(new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), studentModelURL)
    .then(gltf => gltf)
    .catch(error => { pending = null; throw error; });
  return pending;
}

// The emote ids the game already uses, and the clip that plays for each.
export const emoteClips = {'heel-step': 'dance_a', 'side-step': 'dance_b', hinges: 'dance_a', wave: 'wave', clap: 'clap', 'plane-toss': 'reach'};

const skin = [0xc48c69, 0xa76d52, 0xd6a17b, 0x93614e];
const hair = [0x252021, 0x302625, 0x38281d];
const teams = {blue: 0x476db8, red: 0xa24546};
const oneShot = new Set(['jump', 'land', 'reach', 'fall', 'getup']);
const fade = .2;

// speed (m/s on the floor), then the pose flags. Returns the clip that should be playing.
export function chooseClip({speed = 0, crouched = false, air = false, carry = false, landing = false, reach = false, emote = null,
  seated = false, fallen = false, recovering = false, gripping = false}) {
  if (fallen) return 'fall';
  if (recovering) return 'getup';
  if (seated) return 'sit';
  if (gripping && !air) {
    if (crouched) return speed > .12 ? 'grip_crouch_walk' : 'grip_crouch_idle';
    return speed > .12 ? 'grip_walk' : 'carry';
  }
  if (emote && emoteClips[emote]) return emoteClips[emote];
  if (air) return 'jump';
  if (landing) return 'land';
  if (reach && !crouched && speed < 3.1) return 'reach';
  if (crouched) return speed > .12 ? 'crouch_walk' : 'crouch_idle';
  if (speed > 3.1) return 'run';
  if (speed > .12) return 'walk';
  return carry ? 'carry' : 'idle';
}

// Native clip-space speed of the planted sole on the corrected packed v2.
// Test the deformation, not just the ankle track: the stance window is a
// fraction of the clip, and the running clip lasts only ~0.667 s.
const plantedWalkSpeed = 2.8, plantedRunSpeed = 6.66;
export function clipRate(clip, speed) {
  if (clip === 'walk' || clip === 'grip_walk') return MathUtils.clamp(speed / plantedWalkSpeed, .04, 2);
  if (clip === 'run') return MathUtils.clamp(speed / plantedRunSpeed, .32, 1.5);
  if (clip === 'crouch_walk' || clip === 'grip_crouch_walk') return MathUtils.clamp(speed / .9, .6, 1.8);
  return 1;
}

const gripCache = new WeakMap();
const actorClipCache = new WeakMap();
function actorClips(gltf) {
  let clips = actorClipCache.get(gltf);
  if (!clips) {
    clips = withGripClips(withGroundedCrouch(gltf.scene, gltf.animations));
    actorClipCache.set(gltf, clips);
  }
  return clips;
}
const gripArm = /^(upper_arm|forearm)[_.]?[LR]\.quaternion$/;

// Keep the authored walk/crouch locomotion and only swap the exact four
// upper/forearm tracks. Used as the base for IK and as the distant fallback.
function withGripClips(clips) {
  if (gripCache.has(clips)) return gripCache.get(clips);
  const carry = clips.find(clip => clip.name === 'carry');
  const arms = carry?.tracks.filter(track => gripArm.test(track.name));
  const result = clips.slice();
  if (arms?.length === 4 && carry.duration > 0) {
    const replacement = new Map(arms.map(track => [track.name, track]));
    for (const source of clips.filter(clip => ['walk', 'crouch_walk', 'crouch_idle'].includes(clip.name))) {
      if (source.tracks.filter(track => replacement.has(track.name)).length !== 4) continue;
      const tracks = source.tracks.map(track => replacement.has(track.name)
        ? replacement.get(track.name).clone().scale(source.duration / carry.duration) : track);
      result.push(new AnimationClip(`grip_${source.name}`, source.duration, tracks));
    }
  }
  gripCache.set(clips, result);
  return result;
}

export function createStudentActor(gltf, {seed = 0, team = null, authored = false} = {}) {
  const root = clone(gltf.scene);
  // Each actor gets its own colours, so teams and complexions differ without extra models.
  root.updateMatrixWorld(true);
  const dye = new Color(teams[team] ?? 0x202e44);
  const own = new Map();
  root.traverse(object => {
    if (!object.isMesh) return;
    const original = object.material;
    if (!own.has(original)) {
      const copy = original.clone();
      if (!authored) {
        if (original.name === 'skin' || original.name === 'face') copy.color = new Color(skin[seed % skin.length]);
        if (original.name === 'hair') copy.color = new Color(hair[seed % hair.length]);
        if (original.name === 'jacket') copy.color = dye.clone();
        // The night lighting is baked into the map; a character gets a faint glow of its own colour
        // so a player never turns into a black silhouette.
        copy.emissive = copy.color.clone().multiplyScalar(.42).addScalar(.012);
        copy.userData.ownGlow = true;
        finishStudent(copy);
      }
      lightSchoolMaterial(copy);
      own.set(original, copy);
    }
    object.material = own.get(original);
    object.frustumCulled = false;     // skinned bounds do not follow the pose
  });
  // Where he stands on the floor, in the authored pose: both soles and the body over them.
  const touch = (name, width, length, weight, always) => {
    const bone = root.getObjectByName(name) ?? root.getObjectByName(name.replace('.', ''));
    if (!bone) return null;
    const at = root.worldToLocal(bone.getWorldPosition(new Vector3()));
    if (!always) at.z -= .06;
    at.y = .02;
    return {bone, at: bone.worldToLocal(root.localToWorld(at)), wide: width, long: length, weight, always};
  };
  const spots = [touch('hips', .46, .42, .62, true), touch('foot.L', .17, .27, 1), touch('foot.R', .17, .27, 1)].filter(Boolean);
  const shadow = spots.length ? createContactShadow(root, spots) : null;
  let level = null, slope = 0;
  function settle(dt, {speed = 0, air = false, seated = false} = {}) {
    // On stairs a level spot would hang over the lower step.
    const height = root.parent?.position.y ?? 0, distance = speed * dt;
    if (distance > .001) slope += (Math.min(1, Math.abs(height - (level ?? height)) / distance * 4) - slope) * (1 - Math.exp(-dt * 9));
    level = height;
    shadow?.settle(air || seated ? 0 : 1 - slope);
  }
  shadow?.settle();
  const mixer = new AnimationMixer(root);
  const gripIK = createGripArmIK(root);
  const contact = createStudentContact(root);
  let canPoseGrip = false;
  const correctedCrouch = new Set();
  const actions = new Map(actorClips(gltf).map(clip => {
    if (clip.name.endsWith('crouch_walk') && isGroundedCrouch(clip)) correctedCrouch.add(clip.name);
    const action = mixer.clipAction(clip);
    if (oneShot.has(clip.name)) { action.setLoop(LoopOnce, 1); action.clampWhenFinished = true; }
    else action.setLoop(LoopRepeat, Infinity);
    return [clip.name, action];
  }));
  let current = null;

  function play(name, rate = 1) {
    const next = actions.get(name);
    if (!next) return false;
    next.timeScale = rate;
    if (next === current) return true;
    const previous = current?.getClip();
    const target = next.getClip();
    const sharedLocomotion = previous && previous.name.replace(/^grip_/, '') === target.name.replace(/^grip_/, '');
    const previousTime = current?.time;
    next.reset().fadeIn(fade).play();
    // The grip variant changes only arm tracks. Keep the support foot in
    // phase when grabbing or releasing rather than restarting the same stride.
    if (sharedLocomotion) next.time = previousTime * target.duration / previous.duration;
    current?.fadeOut(fade);
    current = next;
    return true;
  }

  play('idle');
  let air = false, landing = 0, fallen = false, recovering = false;
  let pendingMixerTime = 0;

  function sampleMixer() {
    mixer.update(pendingMixerTime);
    pendingMixerTime = 0;
    if (recovering && current === actions.get('getup') && !current.isRunning()) recovering = false;
  }
  return {
    root, mixer,
    get clip() { return current?.getClip().name; },
    get footstepAction() { return current; },
    get needsFrame() { return Boolean(contact?.active || current && this.clip !== 'idle' && current.isRunning()); },
    // dt in seconds, motion as chooseClip takes it; `emote` is an emote id or null.
    // Distant actors reduce skeletal sampling, never state changes or clip selection.
    update(dt, motion, mixInterval = 0) {
      gripIK?.restore();
      contact?.restore();
      // Falling holds the final grounded pose. Recover exactly once when that state ends;
      // seated holds and exits through blend, without playing the prone recovery.
      const down = Boolean(motion.fallen && actions.has('fall'));
      if (down) recovering = false;
      else if (fallen && actions.has('getup')) recovering = true;
      fallen = down;
      const seated = Boolean(motion.seated && actions.has('sit'));
      if (down || recovering || seated) {
        air = false;
        landing = 0;
      } else {
        if (air && !motion.air) landing = .35;
        air = Boolean(motion.air);
        landing = Math.max(0, landing - dt);
      }
      canPoseGrip = !down && !recovering && !seated && !motion.air;
      if (!canPoseGrip) gripIK?.reset();
      let name = chooseClip({...motion, fallen, seated, recovering, landing: landing > 0});
      if (name.startsWith('grip_') && !actions.has(name)) name = name.slice(5);
      const changed = actions.has(name) && current !== actions.get(name);
      if (changed && pendingMixerTime > 0) sampleMixer();
      const speed = motion.speed ?? 0;
      play(name, correctedCrouch.has(name)
        ? crouchRate(actions.get(name).getClip().duration, speed) : clipRate(name, speed));
      pendingMixerTime += dt;
      if (changed || pendingMixerTime + 1e-9 >= mixInterval) sampleMixer();
      if (mixInterval || !canPoseGrip || motion.emote || landing>0 || motion.reach) contact?.reset();
      else contact?.pose(dt,motion);
      settle(dt, {...motion, seated});
    },
    setDeviceGrip(a, b) { gripIK?.poseDevice(a, b); },
    setFurnitureGrip(contact, dt) { return canPoseGrip && Boolean(gripIK?.pose(contact, dt)); },
    // The old procedural rigs were posed by time; this plays the matching clip at that time.
    emote(id, time) {
      gripIK?.reset();
      contact?.reset();
      const name = emoteClips[id];
      const action = actions.get(name);
      if (!action) return;
      if (current !== action) { play(name); action.time = 0; }
      mixer.update(0);
      action.time = time % action.getClip().duration;
      mixer.update(0);
    },
    stop() {
      gripIK?.reset();
      contact?.reset();
      canPoseGrip = false;
      air = fallen = recovering = false;
      landing = pendingMixerTime = 0;
      if (current?.getClip().name !== 'idle') {
        mixer.stopAllAction();
        current = null;
        play('idle');
      }
    },
    dispose() {
      shadow?.dispose();
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
      for (const material of own.values()) material.dispose();
    },
  };
}
