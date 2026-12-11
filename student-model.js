import {AnimationMixer, Color, LoopOnce, LoopRepeat, MathUtils} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';

// The NIS student: one skinned model (characters/student-v1.glb, built by tools/student) with
// idle, walk, run, crouch, jump, land, carry, reach, wave, clap and two dances. Everything here
// is presentation: it picks a clip from the motion it is told about and cross-fades into it.

let pending;
export function prepareStudentModel() {
  pending ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('characters/student-v1.glb')
    .then(gltf => gltf)
    .catch(error => { pending = null; throw error; });
  return pending;
}

// The emote ids the game already uses, and the clip that plays for each.
export const emoteClips = {'heel-step': 'dance_a', 'side-step': 'dance_b', hinges: 'dance_a', wave: 'wave', clap: 'clap', 'plane-toss': 'reach'};

const skin = [0xc48c69, 0xa76d52, 0xd6a17b, 0x93614e];
const hair = [0x252021, 0x302625, 0x38281d];
const teams = {blue: 0x476db8, red: 0xa24546};
const oneShot = new Set(['jump', 'land', 'reach']);
const fade = .2;

// speed (m/s on the floor), then the pose flags. Returns the clip that should be playing.
export function chooseClip({speed = 0, crouched = false, air = false, carry = false, landing = false, reach = false, emote = null}) {
  if (emote && emoteClips[emote]) return emoteClips[emote];
  if (air) return 'jump';
  if (landing) return 'land';
  if (reach && !crouched && speed < 3.1) return 'reach';
  if (crouched) return speed > .12 ? 'crouch_walk' : 'crouch_idle';
  if (speed > 3.1) return 'run';
  if (speed > .12) return 'walk';
  return carry ? 'carry' : 'idle';
}

// Playback speed that keeps the feet from sliding: a walk cycle covers about 1.3 m, a run about 2.6 m.
export function clipRate(clip, speed) {
  if (clip === 'walk') return MathUtils.clamp(speed / 1.3, .6, 2);
  if (clip === 'run') return MathUtils.clamp(speed / 2.6, .8, 1.5);
  if (clip === 'crouch_walk') return MathUtils.clamp(speed / .9, .6, 1.8);
  return 1;
}

export function createStudentActor(gltf, {seed = 0, team = null} = {}) {
  const root = clone(gltf.scene);
  // Each actor gets its own colours, so teams and complexions differ without extra models.
  const own = new Map();
  root.traverse(object => {
    if (!object.isMesh) return;
    const original = object.material;
    if (!own.has(original)) {
      const copy = original.clone();
      if (original.name === 'skin') copy.color = new Color(skin[seed % skin.length]);
      if (original.name === 'hair') copy.color = new Color(hair[seed % hair.length]);
      if (original.name === 'jacket' && teams[team]) copy.color = new Color(teams[team]);
      // The night lighting is baked into the map; a character gets a faint glow of its own colour
      // so a player never turns into a black silhouette.
      copy.emissive = copy.color.clone().multiplyScalar(.42).addScalar(.012);
      own.set(original, copy);
    }
    object.material = own.get(original);
    object.frustumCulled = false;     // skinned bounds do not follow the pose
  });
  const mixer = new AnimationMixer(root);
  const actions = new Map(gltf.animations.map(clip => {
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
    next.reset().fadeIn(fade).play();
    current?.fadeOut(fade);
    current = next;
    return true;
  }

  play('idle');
  let air = false, landing = 0;
  let pendingMixerTime = 0;

  function sampleMixer() {
    mixer.update(pendingMixerTime);
    pendingMixerTime = 0;
  }
  return {
    root, mixer,
    get clip() { return current?.getClip().name; },
    // dt in seconds, motion as chooseClip takes it; `emote` is an emote id or null.
    // The optional cadence only reduces skeletal sampling; flags still update
    // every frame, and changing clips never waits for the cadence budget.
    update(dt, motion, mixInterval = 0) {
      if (air && !motion.air) landing = .35;
      air = Boolean(motion.air);
      landing = Math.max(0, landing - dt);
      const name = chooseClip({...motion, landing: landing > 0});
      const changed = actions.has(name) && current !== actions.get(name);
      if (changed && pendingMixerTime > 0) sampleMixer();
      play(name, clipRate(name, motion.speed ?? 0));
      pendingMixerTime += dt;
      if (changed || pendingMixerTime + 1e-9 >= mixInterval) sampleMixer();
    },
    // The old procedural rigs were posed by time; this plays the matching clip at that time.
    emote(id, time) {
      const name = emoteClips[id];
      const action = actions.get(name);
      if (!action) return;
      if (current !== action) { play(name); action.time = 0; }
      mixer.update(0);
      action.time = time % action.getClip().duration;
      mixer.update(0);
    },
    stop() { play('idle'); },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
      for (const material of own.values()) material.dispose();
    },
  };
}
