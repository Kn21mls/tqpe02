// Repeatable CPU-only benchmark with the production avatar mesh/clips, no rendering.
// In the full-rate control the self pose is unavailable, so no distance shortcut is taken.
import {readFile} from 'node:fs/promises';
import {AnimationMixer, Group} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {createRemoteStudents} from '../remote-students.js';

const bytes = await readFile(new URL('../dist/characters/student-v1.glb', import.meta.url));
const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
const frames = 720;
const trials = 7;
const dt = 1 / 60;
const remotes = Array.from({length: 11}, (_, index) => ({
  id: (index + 1).toString(16).padStart(2, '0'), pose: [index < 3 ? index + 2 : index + 24, 0, 0, 0],
}));
const nativeUpdate = AnimationMixer.prototype.update;
let samples = 0;
AnimationMixer.prototype.update = function(delta) {
  samples++;
  return nativeUpdate.call(this, delta);
};

function trial(distanceLod) {
  const students = createRemoteStudents(new Group(), null, gltf);
  students.sync([{id: 'self', pose: distanceLod ? [0, 0, 0, 0] : null}, ...remotes], 'self', 0, 0);
  const frameMs = [];
  samples = 0;
  try {
    for (let frame = 1; frame <= frames; frame++) {
      const t = performance.now();
      students.update(dt, frame * dt * 1000);
      frameMs.push(performance.now() - t);
    }
    return {samples, frameMs};
  } finally { students.dispose(); }
}

const samplesByMode = [[], []];
const timesByMode = [[], []];
trial(false);
trial(true);
for (let i = 0; i < trials; i++) {
  for (const mode of i % 2 ? [true, false] : [false, true]) {
    const {samples, frameMs} = trial(mode);
    samplesByMode[+mode].push(samples);
    timesByMode[+mode].push(...frameMs);
  }
}
const quantile = (values, q) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * q) - 1];
};
console.log(JSON.stringify({
  framesPerTrial: frames, trials, syntheticFps: 60, avatars: remotes.length, distantAvatars: 8,
  fullRate: stats(0), distanceLod: stats(1),
}, null, 2));

function stats(i) {
  return {
    samplesPerTrial: quantile(samplesByMode[i], .5),
    medianMs: quantile(timesByMode[i], .5),
    p95Ms: quantile(timesByMode[i], .95),
  };
}
