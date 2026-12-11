export const spatialRange = 18;
export const spatialReference = 1.2;
const wallCutoff = 780;
const roomWet = .24;
const openWet = .08;

function setPosition(node, point, time) {
  if (node.positionX) {
    node.positionX.setValueAtTime(point.x, time);
    node.positionY.setValueAtTime(point.y, time);
    node.positionZ.setValueAtTime(point.z, time);
  } else node.setPosition(point.x, point.y, point.z);
}

export function setListenerPose(context, position, forward) {
  const {listener, currentTime: time} = context;
  setPosition(listener, position, time);
  if (listener.forwardX) {
    listener.forwardX.setValueAtTime(forward.x, time);
    listener.forwardY.setValueAtTime(forward.y, time);
    listener.forwardZ.setValueAtTime(forward.z, time);
  } else listener.setOrientation(forward.x, forward.y, forward.z, 0, 1, 0);
}

// Uses the same live collision ray as movement, but ignores the small part of
// the ray next to the sound source so its contact surface isn't its occluder.
export function worldSoundSource(listener, point, ray, hit, limit = spatialRange) {
  const distance = ray.subVectors(point, listener).length();
  if (!Number.isFinite(distance) || distance >= limit) return null;
  const blocked = distance > .35 && Boolean(hit(listener, ray.divideScalar(distance), distance - .30));
  return {point, blocked};
}

export function connectSpatialVoice(context, tail, bus, reverb, point, blocked, nodes, maxDistance = spatialRange) {
  if (blocked) {
    const lowpass = context.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = wallCutoff;
    tail.connect(lowpass);
    tail = lowpass;
    nodes.push(lowpass);
  }
  const panner = context.createPanner();
  panner.panningModel = 'equalpower';
  panner.distanceModel = 'linear';
  panner.refDistance = spatialReference;
  panner.maxDistance = maxDistance;
  panner.rolloffFactor = 1;
  setPosition(panner, point, context.currentTime);
  tail.connect(panner);
  panner.connect(bus);
  panner.connect(reverb);
  nodes.push(panner);
}

// One short shared impulse per context. Deterministic noise avoids audio assets and
// separate convolution for each voice. Nearby surfaces determine the wet mix.
export function createSchoolReverb(context, bus, enclosed) {
  const frames = Math.floor(context.sampleRate * .49);
  const impulse = context.createBuffer(2, frames, context.sampleRate);
  let seed = 33412;
  for (let channel = 0; channel < impulse.numberOfChannels; channel++) {
    const data = impulse.getChannelData(channel);
    for (let i = 0; i < frames; i++) {
      if (i < .012 * context.sampleRate) continue;
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      data[i] = (seed / 0x80000000 - 1) * (1 - i / frames) ** 3;
    }
  }
  const input = context.createConvolver(), wet = context.createGain();
  input.buffer = impulse;
  wet.gain.value = enclosed ? roomWet : openWet;
  input.connect(wet).connect(bus);
  return {input, setEnclosed(value) {
    wet.gain.setTargetAtTime(value ? roomWet : openWet, context.currentTime, .16);
  }};
}
