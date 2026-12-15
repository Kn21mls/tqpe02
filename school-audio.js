import {fillStudentExhale} from './student-exertion-audio.js';
import {fillTennisCatch, tennisCatchSeconds} from './tennis-catch-audio.js';
import {createBallastCue, createBuildingAudio, loadBuildingAir} from './building-audio.js';
import {readSoundMix, soundFader} from './sound-mix.js';
import {fillOperatorCue, operatorCueProfile, roundFeedbackProfile} from './operator-sound-cues.js';
import {loadFoley} from './school-foley.js';
import {createFurnitureAudioCues, fillFurnitureSample} from './furniture-audio.js';
import {huntRules} from './hunt-rules.js';
import {createVoiceBudget} from './audio-voices.js';
import {doorSoundSeconds, fillDoorSound} from './door-audio.js';
import {connectSpatialVoice, createSchoolReverb, setListenerPose} from './audio-spatial.js';

const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
let context, bus, exterior, hum, humReturn, steps, foley, ballastFilter, lampStarterSample;
const ballastLevel = .021;
// Voicing of the direct fluorescent sound only, independent of the wet
// return. Open space, stairs and unknown areas keep the original corridor.
const corridorBallast = {level: 1, cutoff: 820};
const ballastProfiles = {
  room: {level: .88, cutoff: 390},
  gym: {level: .83, cutoff: 630},
  atrium: {level: .74, cutoff: 270},
};
let classroomUnlit = false, lampLoss = 0, ballastTexture, ballastRoomProfile = corridorBallast;
const ballastGain = () => classroomUnlit ? 0 : ballastLevel * (1 - .30 * lampLoss);
const ballastCutoff = amount => ballastRoomProfile.cutoff - (ballastRoomProfile.cutoff - 160) * amount;
const ballastTextureLevel = () => .88 * ballastRoomProfile.level;
let channelBuses, soundMix = readSoundMix(), foreground = true, suspendTimer;
let enabled = false, insideCover = false, enclosed = false, reverb;
const effects = createVoiceBudget();
const furnitureCues = createFurnitureAudioCues();
const furnitureSamples = new Map();
const lampCue = createBallastCue();
const canHearBuilding = () => schoolAudioRunning() && !insideCover && soundMix.master > 0 && soundMix.ambience > 0;
const building = createBuildingAudio({
  canPlay: canHearBuilding,
  prepare: () => loadBuildingAir(context),
  play: sample => playBuffered(sample, .19, .96 + Math.random() * .09, 0, 770, 'lowpass', false, undefined, undefined, false, 'ambience'),
});
function syncClock() {
  clearTimeout(suspendTimer);
  if (!context) return;
  if (outputOpen() && soundMix.master > 0) {
    if (context.state === 'suspended') context.resume?.().catch(() => {});
  } else if (context.state === 'running' && typeof context.suspend === 'function') {
    // Leave a short audio-clock window for the mute/cover and shot tails.
    suspendTimer = setTimeout(() => {
      if (!outputOpen() || soundMix.master === 0) context.suspend().catch(() => {});
    }, 360);
  }
}
function syncBuilding() {
  if (context && outputOpen() && soundMix.master > 0 && soundMix.ambience > 0) building.start();
  else building.stop();
}

const outputOpen = () => enabled && foreground;
const masterLevel = () => outputOpen() ? (insideCover ? .49 : .72) * soundFader(soundMix.master) : 0;
const fadeParam = (param, value, time, smoothing = .075) => {
  param.cancelScheduledValues?.(time);
  param.setTargetAtTime(value, time, smoothing);
};
function clearLocalSound() {
  building.stop();
  effects.clear();
  furnitureCues.clear();
  if (humReturn) fadeParam(humReturn.gain, 1, context.currentTime, .04);
}

function setup() {
  context = new Audio();
  if (globalThis.location?.protocol.startsWith('http')) loadFoley(context).then(bank => { foley=bank; });
  bus = context.createGain();
  foreground = !globalThis.document?.hidden;
  bus.gain.value = masterLevel();
  exterior = context.createBiquadFilter();
  exterior.type = 'lowpass';
  exterior.frequency.value = insideCover ? 780 : 22000;
  bus.connect(exterior);
  if (typeof context.createDynamicsCompressor === 'function') {
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -11;
    limiter.knee.value = 12;
    limiter.ratio.value = 7;
    limiter.attack.value = .008;
    limiter.release.value = .23;
    // Compensate Web Audio's compressor make-up gain so quiet pre-existing
    // feedback and room tone keep roughly their original level.
    const compensated = context.createGain();
    compensated.gain.value = .72;
    exterior.connect(limiter).connect(compensated).connect(context.destination);
  } else exterior.connect(context.destination);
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
  channelBuses = Object.fromEntries(['ambience','effects','interface','threat'].map(key => {
    const gain = context.createGain();
    gain.gain.value = soundFader(soundMix[key]);
    gain.connect(bus);
    return [key,gain];
  }));
  ballastFilter = context.createBiquadFilter();
  ballastFilter.type = 'lowpass';
  ballastFilter.frequency.value = ballastCutoff(lampLoss);
  // Vary brightness/strength of the ballast, not its pitched 100 Hz carrier.
  // The two slow clocks are small, start once per game context, and suspend
  // with it. Their output sits before the corridor and user mute envelopes.
  ballastTexture = context.createGain();
  ballastTexture.gain.value = ballastTextureLevel();
  const textureTime = context.createOscillator(), textureDepth = context.createGain();
  const textureDrift = context.createOscillator(), driftDepth = context.createGain();
  textureTime.frequency.value = .078;
  textureDepth.gain.value = .093;
  textureDrift.frequency.value = .113;
  driftDepth.gain.value = .024;
  textureDrift.connect(driftDepth).connect(textureTime.frequency);
  textureTime.connect(textureDepth).connect(ballastTexture.gain);
  ballast.connect(hum).connect(ballastFilter).connect(ballastTexture).connect(humReturn).connect(channelBuses.ambience);
  ballast.start();
  harmonic.start();
  textureTime.start();
  textureDrift.start();
  globalThis.document?.addEventListener('visibilitychange', () => {
    foreground = !document.hidden;
    if (!foreground) clearLocalSound();
    fadeParam(bus.gain, masterLevel(), context.currentTime, .055);
    syncBuilding();
    syncClock();
  });
  syncBuilding();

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
    if (context.state !== 'running' && soundMix.master > 0) context.resume().catch(() => {});
    syncClock();
  } catch {}
}

export function setSchoolAudio(active) {
  const next = Boolean(active);
  if (enabled === next) return;
  if (!next) clearLocalSound();
  enabled = next;
  if (bus) fadeParam(bus.gain, masterLevel(), context.currentTime, .08);
  syncBuilding();
  syncClock();
}

export function setSchoolAudioMix(value) {
  const next = readSoundMix(value);
  if (bus) {
    for (const [key, node] of Object.entries(channelBuses)) {
      if (next[key] !== soundMix[key]) fadeParam(node.gain, soundFader(next[key]), context.currentTime);
    }
  }
  const masterChanged = next.master !== soundMix.master;
  if (masterChanged && next.master === 0) clearLocalSound();
  soundMix = next;
  if (bus && masterChanged) fadeParam(bus.gain, masterLevel(), context.currentTime);
  syncBuilding();
  if (masterChanged) syncClock();
}

export function schoolAudioHorrorIntensity() { return soundMix.intensity / 100; }
export function schoolAudioOutput(channel = 'threat') {
  if (!schoolAudioRunning() || !Object.hasOwn(channelBuses, channel) || soundMix[channel] === 0) return null;
  return {context, destination:channelBuses[channel]};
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
  if (!hum) return;
  hum.gain.setTargetAtTime(ballastGain(), context.currentTime, .16);
  fadeParam(ballastFilter.frequency, ballastCutoff(lampLoss), context.currentTime, .14);
}

// Only the 100/200 Hz lamp circuit follows its switch. Do not duck
// ventilation, steps, the room return or any of the control faders.
export function setClassroomUnlit(unlit) {
  if (classroomUnlit === unlit) return;
  classroomUnlit = unlit;
  if (hum) fadeParam(hum.gain, ballastGain(), context.currentTime, unlit ? .085 : .14);
}

export function setCoverAudio(covered) {
  if (covered === insideCover) return;
  insideCover = covered;
  exterior?.frequency.setTargetAtTime(covered ? 780 : 22000, context.currentTime, .12);
  if (bus) fadeParam(bus.gain, masterLevel(), context.currentTime, .12);
}

export function schoolAudioRunning() { return outputOpen() && soundMix.master > 0 && context?.state === 'running'; }
export function updateSchoolListener(position, forward) {
  if (schoolAudioRunning()) setListenerPose(context, position, forward);
}
export function setSchoolAcoustics(value) {
  if (enclosed === value) return;
  enclosed = value;
  reverb?.setEnclosed(value);
  const zone = value === true ? 'room' : value;
  const next = Object.hasOwn(ballastProfiles, zone) ? ballastProfiles[zone] : corridorBallast;
  if (next === ballastRoomProfile) return;
  ballastRoomProfile = next;
  if (!ballastTexture) return; // setup() will use the accepted zone on unlock.
  const now = context.currentTime;
  fadeParam(ballastTexture.gain, ballastTextureLevel(), now, .38);
  fadeParam(ballastFilter.frequency, ballastCutoff(lampLoss), now, .38);
}

export function groundContactMaterial(contact) {
  const material = contact?.object?.material;
  return (Array.isArray(material) ? material[contact.face?.materialIndex ?? 0] : material)?.name;
}

export function groundStepSurface(material, monitor = false) {
  if (monitor) return 'monitor';
  if (typeof material !== 'string') return 'hard';
  // Both paint layers on the shipped gym floor coat the same sports surface.
  if (material === 'V15 • спортивное покрытие' || material === 'V15 • синяя разметка' ||
      material === 'court_white') return 'sport';
  if (material === '77 · Антрацитовый ворс' || /carpet|rubber|fabric/i.test(material)) return 'soft';
  if (material === 'hall_maple' || /wood|oak|parquet/i.test(material)) return 'wood';
  return 'hard';
}

const stepProfile = Object.freeze({
  hard: [.91, 3100, .34], wood: [.91, 1350, .34], soft: [.91, 580, .34],
  sport: [.87, 1950, .34 * .88], monitor: [.68, 1000, .34],
});

export function playStep(strength = 1, pan = 0, surface = 'hard', worldSource) {
  if (!schoolAudioRunning()) return;
  const recorded = foley?.(surface === 'monitor' ? 'hard' : surface);
  const sample = recorded || steps[Math.floor(Math.random() * steps.length)];
  const [pitch, frequency, gain] = Object.hasOwn(stepProfile, surface) ? stepProfile[surface] : stepProfile.hard;
  playBuffered(sample, strength * gain, pitch + Math.random() * .19, pan, recorded ? frequency*1.55 : frequency, 'lowpass', false, worldSource, undefined, !worldSource);
}

// A panel sparking after a wrong switch: a short crackle of filtered noise bursts, no sudden loud peak.
let sparkSample;
let breathSample;
export function playMonitorBreath(strength = 1) {
  if (!schoolAudioRunning()) return;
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

// Heard only by this player. Never a source for the Warden, peers, or replay.
let studentExhale;
export function playStudentExhale() {
  if (!schoolAudioRunning()) return;
  if (!studentExhale) {
    studentExhale = context.createBuffer(1, Math.round(context.sampleRate * .52), context.sampleRate);
    fillStudentExhale(studentExhale.getChannelData(0));
  }
  playBuffered(studentExhale, .12, 1, 0, 1400, 'lowpass');
}

// The hand receives the ball only after a verified clean catch. Near-field
// cloth/ball resonance goes through existing effects and the same voice cap.
const tennisCatchBuffers = [];
let catchVariant = 0;
export function playTennisCatch() {
  if (!schoolAudioRunning() || soundMix.effects === 0) return;
  const variant = catchVariant++ & 1;
  if (!tennisCatchBuffers[variant]) {
    const rate = context.sampleRate;
    const sample = context.createBuffer(1, Math.ceil(rate * tennisCatchSeconds), rate);
    fillTennisCatch(sample.getChannelData(0), rate, variant);
    tennisCatchBuffers[variant] = sample;
  }
  playBuffered(tennisCatchBuffers[variant], .26, 1, .13, 1900, 'lowpass');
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

// A mechanical detent on each actual rocker change. Distinct from a lamp
// strike, which belongs only to power-on and still observes its cooldown.
const rockerSamples = [];
export function playLightSwitch(source, on) {
  if (!source || source.blocked || !schoolAudioRunning()) return;
  if (soundMix.effects > 0) {
    const index = on ? 1 : 0;
    if (!rockerSamples[index]) {
      const hz = context.sampleRate;
      const sample = context.createBuffer(1, Math.ceil(.065 * hz), hz);
      const data = sample.getChannelData(0);
      const contact = t => t < 0 ? 0 : Math.min(1, t * 4600) * Math.exp(-t * 168) *
        (.46 * Math.sin(2 * Math.PI * (on ? 972 : 818) * t) + .32 * Math.sin(2 * Math.PI * 2350 * t));
      for (let i = 0; i < data.length; i++) {
        const t = i / hz;
        data[i] = contact(t) + .56 * contact(t - (on ? .014 : .019));
      }
      rockerSamples[index] = sample;
    }
    playBuffered(rockerSamples[index], .16, 1, 0, 3850, 'lowpass', false, source, 9);
  }
  if (on) playLampStarter(source);
}

export function playLampStarter(source) {
  if (!source || source.blocked || !canHearBuilding() || !lampCue(context.currentTime)) return;
  if (!lampStarterSample) {
    const hz=context.sampleRate, n=Math.floor(.165*hz);
    lampStarterSample=context.createBuffer(1,n,hz);
    const data=lampStarterSample.getChannelData(0);
    let noise=0;
    for (let i=0;i<n;i++) {
      const t=i/hz, envelope=Math.min(1,t/.024)*Math.exp(-t*33)*(1-i/n);
      noise=.78*noise+.22*(Math.random()*2-1);
      data[i]=envelope*(noise*.53+.46*Math.sin(2*Math.PI*t*(246-36*t)));
    }
  }
  playBuffered(lampStarterSample,.075,.96+Math.random()*.09,0,1150,'lowpass',false,source,9,false,'ambience');
}

let doorOpenSample, doorCloseSample, throwSample;
const impactSamples = new Map();

function playBuffered(sample, volume, rate = 1, pan = 0, filterFreq = 0, filterType = 'lowpass', important = false, worldSource, maxDistance, reflectLocal = false, channel = 'effects') {
  if (!schoolAudioRunning()) return;
  const target = Object.hasOwn(channelBuses, channel) ? channel : 'effects';
  // A zero fader is a hard gate for *new* voices. Chromium can defer an
  // idle channel's AudioParam ramp until the next audio block is pulled.
  // Already playing sounds still take the normal short fade.
  if (soundMix[target] === 0) return;
  const output = channelBuses[target];
  const reflectOnEffects = target === 'effects';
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
      // The one shared school reverb returns on Effects. An ambience voice
      // must not send a tail around its own slider through that other bus.
      if (reflectOnEffects) reverb ??= createSchoolReverb(context, output, enclosed);
      connectSpatialVoice(context, gain, output, reflectOnEffects ? reverb.input : null,
        worldSource.point, worldSource.blocked, nodes, maxDistance);
    } else if (context.createStereoPanner) {
      const panner = context.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      gain.connect(panner).connect(output);
      if (reflectLocal && reflectOnEffects && context.createConvolver) {
        reverb ??= createSchoolReverb(context, channelBuses.effects, enclosed);
        panner.connect(reverb.input);
      }
      nodes.push(panner);
    } else gain.connect(output);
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
  if (!schoolAudioRunning()) return;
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
  if (!schoolAudioRunning()) return;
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
  if (!schoolAudioRunning()) return;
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

export function playJump(grounded, findSupport, monitor = false) {
  // A coyote jump can succeed even with no foot on a surface to make a sound.
  if (!grounded || !schoolAudioOutput('effects')) return;
  const support = findSupport();
  if (support) playStep(.45, 0, groundStepSurface(groundContactMaterial(support), monitor));
}

// Synthesised shutter detent and ascending/descending confirmation tones.
// Uses the existing muted/context and output routing, no media permissions.
const phoneSounds=new Map();
function playDeskCue(kind, profile) {
  if (!phoneSounds.has(kind)) {
    const rate=context.sampleRate;
    const sample=context.createBuffer(1,Math.ceil(rate*profile.length),rate);
    fillOperatorCue(sample.getChannelData(0),rate,kind);
    phoneSounds.set(kind,sample);
  }
  playBuffered(phoneSounds.get(kind),profile.gain,1,0,profile.cutoff,'lowpass',false,undefined,undefined,false,'interface');
}

export function playRoundFeedback(kind) {
  const profile=roundFeedbackProfile(kind);
  if (!profile || !schoolAudioRunning() || soundMix.interface===0) return;
  playDeskCue(kind,profile);
}
export function playPhoneSound(action) {
  const review=operatorCueProfile(action);
  if (!review && !['click','start','stop'].includes(action)) return;
  if (!schoolAudioRunning() || soundMix.interface===0 || soundMix.master===0) return;
  if (review) return playDeskCue(action, review);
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
  playBuffered(phoneSounds.get(action),.26,1,0,4200,'lowpass',true,undefined,undefined,false,'interface');
}
