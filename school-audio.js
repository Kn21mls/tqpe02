import {loadFoley} from './school-foley.js';
import {createFurnitureAudioCues, fillFurnitureSample} from './furniture-audio.js';
import {huntRules} from './hunt-rules.js';
import {createVoiceBudget} from './audio-voices.js';
import {doorSoundSeconds, fillDoorSound} from './door-audio.js';
import {connectSpatialVoice, createSchoolReverb, setListenerPose} from './audio-spatial.js';

const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
let context, bus, exterior, hum, humReturn, steps, foley;
const ballastLevel = .021;
let lampLoss = 0;
const ballastGain = () => ballastLevel * (1 - .30 * lampLoss);
let enabled = false, insideCover = false, enclosed = false, reverb;
const effects = createVoiceBudget();
const furnitureCues = createFurnitureAudioCues();
const furnitureSamples = new Map();

function setup() {
  context = new Audio();
  if (globalThis.location?.protocol.startsWith('http')) loadFoley(context).then(bank => { foley=bank; });
  bus = context.createGain();
  bus.gain.value = enabled ? (insideCover ? .49 : .72) : 0;
  exterior = context.createBiquadFilter();
  exterior.type = 'lowpass';
  exterior.frequency.value = insideCover ? 780 : 22000;
  bus.connect(exterior).connect(context.destination);
  const ballast = context.createOscillator();
  ballast.type = 'triangle';
  ballast.frequency.value = 100;
  const harmonic = context.createOscillator();
  harmonic.frequency.value = 200.6;
  hum = context.createGain();
  hum.gain.value = ballastGain();
  const overtone = context.createGain();
  overtone.gain.value = 0.12;
  harmonic.connect(overtone).connect(hum);
  humReturn = context.createGain();
  ballast.connect(hum).connect(humReturn).connect(bus);
  ballast.start();
  harmonic.start();

  steps = Array.from({length: 5}, (_, variant) => {
    const sample = context.createBuffer(1, Math.floor(context.sampleRate * 0.13), context.sampleRate);
    const buffer = sample.getChannelData(0);
    const pitch = 0.91 + variant * 0.045;
    function impact(t) {
      if (t < 0) return 0;
      const attack = Math.min(1, t * 1450);
      const body = 0.48 * Math.sin(t * 2 * Math.PI * 133 * pitch) * Math.exp(-t * 112);
      const tap = 0.31 * Math.sin(t * 2 * Math.PI * 422 * pitch) * Math.exp(-t * 165);
      const edge = 0.22 * Math.sin(t * 2 * Math.PI * 1130 * pitch) * Math.exp(-t * 620);
      return attack * (body + tap + edge);
    }
    for (let i = 0; i < buffer.length; i++) {
      const t = i / context.sampleRate;
      // Heel and sole land separately, with two quiet corridor reflections.
      buffer[i] = impact(t) + 0.39 * impact(t - 0.022 - variant * 0.001)
        + 0.065 * impact(t - 0.041) + 0.032 * impact(t - 0.067);
    }
    return sample;
  });
}

export function unlockSchoolAudio() {
  if (!Audio) return;
  try {
    if (!context) setup();
    if (context.state !== 'running') context.resume().catch(() => {});
  } catch {}
}

export function setSchoolAudio(active) {
  if (enabled && !active) {
    effects.clear();
    furnitureCues.clear();
    if (humReturn) {
      humReturn.gain.cancelScheduledValues(context.currentTime);
      humReturn.gain.setTargetAtTime(1, context.currentTime, .04);
    }
  }
  enabled = active;
  bus?.gain.setTargetAtTime(active ? (insideCover ? .49 : .72) : 0, context.currentTime, 0.08);
}

// The room falls quiet for a beat. Leave voices, navigation sounds and
// the independent corridor-light envelope alone.
export function hushBallast() {
  if (!schoolAudioRunning()) return;
  const gain = humReturn.gain, now = context.currentTime;
  gain.setTargetAtTime(.12, now, .025);
  gain.setTargetAtTime(1, now + .32, .17);
}

// Fade only the fluorescent ballast, never footsteps, cover filtering, impacts or the master bus.
export function setCorridorLampLoss(loss) {
  const next = Number.isFinite(loss) ? Math.min(1, Math.max(0, loss)) : 0;
  if (next === lampLoss) return;
  lampLoss = next;
  if (hum) hum.gain.setTargetAtTime(ballastGain(), context.currentTime, .16);
}

export function setCoverAudio(covered) {
  insideCover = covered;
  exterior?.frequency.setTargetAtTime(covered ? 780 : 22000, context.currentTime, .12);
  if (bus) bus.gain.setTargetAtTime(enabled ? (covered ? .49 : .72) : 0, context.currentTime, .12);
}

export function schoolAudioRunning() { return enabled && context?.state === 'running'; }
export function updateSchoolListener(position, forward) {
  if (schoolAudioRunning()) setListenerPose(context, position, forward);
}
export function setSchoolAcoustics(value) {
  if (enclosed === value) return;
  enclosed = value;
  reverb?.setEnclosed(value);
}

export function groundStepSurface(material, monitor = false) {
  if (monitor) return 'monitor';
  if (typeof material !== 'string') return 'hard';
  if (material === 'V15 • спортивное покрытие') return 'sport';
  if (material === '77 · Антрацитовый ворс' || /carpet|rubber|fabric/i.test(material)) return 'soft';
  if (material === 'hall_maple' || /wood|oak|parquet/i.test(material)) return 'wood';
  return 'hard';
}

const stepProfile = Object.freeze({
  hard: [.91, 3100, .34], wood: [.91, 1350, .34], soft: [.91, 580, .34],
  sport: [.87, 1950, .34 * .88], monitor: [.68, 1000, .34],
});

export function playStep(strength = 1, pan = 0, surface = 'hard', worldSource) {
  if (!enabled || context?.state !== 'running') return;
  const recorded = foley?.(surface === 'monitor' ? 'hard' : surface);
  const sample = recorded || steps[Math.floor(Math.random() * steps.length)];
  const [pitch, frequency, gain] = Object.hasOwn(stepProfile, surface) ? stepProfile[surface] : stepProfile.hard;
  playBuffered(sample, strength * gain, pitch + Math.random() * .19, pan, recorded ? frequency*1.55 : frequency, 'lowpass', false, worldSource, undefined, !worldSource);
}

// A panel sparking after a wrong switch: a short crackle of filtered noise bursts, no sudden loud peak.
let sparkSample;
let breathSample;
export function playMonitorBreath(strength = 1) {
  if (!enabled || context?.state !== 'running') return;
  if (!breathSample) {
    const length = Math.floor(context.sampleRate * 1.15);
    breathSample = context.createBuffer(1, length, context.sampleRate);
    const data = breathSample.getChannelData(0);
    let previous = 0;
    for (let i = 0; i < length; i++) {
      const p = i / length;
      previous += ((Math.random() * 2 - 1) - previous) * .09;
      data[i] = previous * Math.sin(Math.PI * p) ** 2 * (.65 + Math.sin(p * Math.PI * 2) * .35);
    }
  }
  playBuffered(breathSample, strength * .11, 1, 0, 460, 'lowpass', true);
}

export function playSpark(worldSource) {
  if (!worldSource || !schoolAudioRunning()) return;
  if (!sparkSample) {
    sparkSample = context.createBuffer(1, Math.floor(context.sampleRate * 0.42), context.sampleRate);
    const buffer = sparkSample.getChannelData(0);
    let level = 0;
    for (let i = 0; i < buffer.length; i++) {
      const t = i / context.sampleRate;
      if (Math.random() < 0.0016) level = 0.5 + Math.random() * 0.5;
      level *= 0.9985;
      buffer[i] = (Math.random() * 2 - 1) * level * Math.exp(-t * 5.5);
    }
  }
  playBuffered(sparkSample, .22, 1, 0, 1800, 'highpass', true, worldSource, huntRules.sparkNoise);
}

let doorOpenSample, doorCloseSample, throwSample;
const impactSamples = new Map();

function playBuffered(sample, volume, rate = 1, pan = 0, filterFreq = 0, filterType = 'lowpass', important = false, worldSource, maxDistance, reflectLocal = false) {
  if (!enabled || context?.state !== 'running') return;
  effects.play(important, () => {
    const source = context.createBufferSource();
    source.buffer = sample;
    source.playbackRate.value = rate;
    const gain = context.createGain();
    gain.gain.value = volume * (worldSource?.blocked ? .37 : 1);
    const nodes = [source, gain];
    let tail = source;
    if (filterFreq > 0) {
      const filter = context.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.value = filterFreq;
      tail.connect(filter);
      tail = filter;
      nodes.push(filter);
    }
    tail.connect(gain);
    if (worldSource && context.createPanner) {
      reverb ??= createSchoolReverb(context, bus, enclosed);
      connectSpatialVoice(context, gain, bus, reverb.input, worldSource.point, worldSource.blocked, nodes, maxDistance);
    } else if (context.createStereoPanner) {
      const panner = context.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      gain.connect(panner).connect(bus);
      if (reflectLocal && context.createConvolver) {
        reverb ??= createSchoolReverb(context, bus, enclosed);
        panner.connect(reverb.input);
      }
      nodes.push(panner);
    } else gain.connect(bus);
    return {source, nodes};
  });
}

// Sample is an observable body pose/speed with material and optional collision impulse.
export function playFurnitureMotion(id, now, sample, sourceAt, contact) {
  if (sample !== null && !schoolAudioRunning()) return;
  let source;
  furnitureCues.update(id, now, sample, ({kind, volume, rate, cutoff, point}) => {
    // Resistance drives scrape synthesis; only the audible ray determines occlusion.
    if (source === undefined) {
      // Probe the near surface, not the centre surrounded by the piece itself.
      // The audible location still follows the measured body, not player input.
      const audible = sourceAt ? sourceAt(contact ?? point) : {blocked: false};
      source = audible ? {point, blocked: audible.blocked} : null;
    }
    if (!source) return;
    let buffer = (kind === 'impact' && foley?.('thump')) || furnitureSamples.get(kind);
    if (!buffer) {
      const seconds = kind === 'strain' ? .46 : kind === 'scrape' ? .23 : kind === 'start' ? .17 : .13;
      buffer = context.createBuffer(1, Math.floor(context.sampleRate * seconds), context.sampleRate);
      fillFurnitureSample(buffer.getChannelData(0), context.sampleRate, kind);
      furnitureSamples.set(kind, buffer);
    }
    playBuffered(buffer, volume, rate, 0, cutoff, 'lowpass', false, source);
  });
}

export function playDoor(open = true, pan = 0, worldSource, type) {
  if (!enabled || context?.state !== 'running') return;
  if (type === 'desk') return playThrow(pan);
  const click = foley?.(type === 'locker' ? (open ? 'unlock' : 'latch') : (open ? 'open' : 'close'));
  if (click) return playBuffered(click,.29,.94+Math.random()*.10,pan,4500,'lowpass',false,worldSource,undefined,!worldSource);
  let sample = open ? doorOpenSample : doorCloseSample;
  if (!sample) {
    sample = context.createBuffer(1, Math.floor(context.sampleRate * doorSoundSeconds), context.sampleRate);
    fillDoorSound(sample.getChannelData(0), context.sampleRate, open);
    if (open) doorOpenSample = sample;
    else doorCloseSample = sample;
  }
  playBuffered(sample, 0.42, 1, pan, 2400, 'lowpass', false, worldSource);
}

export function playThrow(pan = 0) {
  if (!enabled || context?.state !== 'running') return;
  if (foley) return playBuffered(foley('sleeve'),.16,1.35+Math.random()*.15,pan,3800);
  if (!throwSample) {
    throwSample = context.createBuffer(1, Math.floor(context.sampleRate * 0.14), context.sampleRate);
    const buffer = throwSample.getChannelData(0);
    for (let i = 0; i < buffer.length; i++) {
      const t = i / context.sampleRate;
      const env = Math.sin(Math.min(1, t / 0.14) * Math.PI);
      buffer[i] = (Math.random() * 2 - 1) * env * 0.28;
    }
  }
  playBuffered(throwSample, 0.35, 1.15, pan, 1600);
}

export function playImpact(strength = 0.6, pan = 0, profile = [105, 1400], worldSource, sound) {
  if (!enabled || context?.state !== 'running') return;
  const [pitch, cutoff] = profile;
  const clip = foley?.(sound ?? (pitch === 105 ? 'thump' : null));
  if (clip) return playBuffered(clip,Math.max(.05,Math.min(1,strength))*.35,.93+Math.random()*.16,pan,cutoff*2,'lowpass',false,worldSource);
  let impactSample = impactSamples.get(pitch);
  if (!impactSample) {
    impactSample = context.createBuffer(1, Math.floor(context.sampleRate * 0.11), context.sampleRate);
    const buffer = impactSample.getChannelData(0);
    for (let i = 0; i < buffer.length; i++) {
      const t = i / context.sampleRate;
      const body = Math.sin(t * 2 * Math.PI * pitch) * Math.exp(-t * 48) * 0.65;
      const knock = Math.sin(t * 2 * Math.PI * pitch * 2.48) * Math.exp(-t * 90) * 0.3;
      buffer[i] = body + knock;
    }
    impactSamples.set(pitch, impactSample);
  }
  const s = Math.max(0.05, Math.min(1, strength));
  playBuffered(impactSample, s * 0.45, 0.92 + Math.random() * 0.18, pan, cutoff, 'lowpass', false, worldSource);
}

export function playJump() {
  if (!enabled || context?.state !== 'running') return;
  playStep(0.45, 0);
}

// Synthesised shutter detent and ascending/descending confirmation tones.
// Uses the existing muted/context and output routing, no media permissions.
const phoneSounds=new Map();
export function playPhoneSound(action) {
  if(!schoolAudioRunning()) return;
  if(!phoneSounds.has(action)) {
    const hz=context.sampleRate;
    const sample=context.createBuffer(1,Math.floor(hz*.22),hz);
    const buf=sample.getChannelData(0);
    for(let i=0;i<buf.length;i++) {
      const t=i/hz;
      buf[i]=(Math.random()-.5)*Math.exp(-t*165);
      if(action==='click') continue;
      const second=t>.093, local=second ? t-.093 : t;
      const f=second===(action==='start') ? 988 : 660;
      buf[i]+=.4*Math.sin(2*Math.PI*f*local)*Math.min(1,local*400)*Math.exp(-local*33);
    }
    phoneSounds.set(action,sample);
  }
  playBuffered(phoneSounds.get(action),.26,1,0,4200,'lowpass',true);
}
