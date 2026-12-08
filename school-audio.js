const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
let context, bus, hum, steps;
let enabled = false;

function setup() {
  context = new Audio();
  bus = context.createGain();
  bus.gain.value = enabled ? 0.72 : 0;
  bus.connect(context.destination);
  const ballast = context.createOscillator();
  ballast.type = 'triangle';
  ballast.frequency.value = 100;
  const harmonic = context.createOscillator();
  harmonic.frequency.value = 200.6;
  hum = context.createGain();
  hum.gain.value = 0.021;
  const overtone = context.createGain();
  overtone.gain.value = 0.12;
  harmonic.connect(overtone).connect(hum);
  ballast.connect(hum).connect(bus);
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
  enabled = active;
  bus?.gain.setTargetAtTime(active ? 0.72 : 0, context.currentTime, 0.08);
}

export function playStep(strength = 1, pan = 0, surface = 'hard') {
  if (!enabled || context?.state !== 'running') return;
  const source = context.createBufferSource();
  source.buffer = steps[Math.floor(Math.random() * steps.length)];
  source.playbackRate.value = 0.91 + Math.random() * 0.19;
  const gain = context.createGain();
  gain.gain.value = strength * 0.34;
  const tone = context.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = surface === 'soft' ? 580 : surface === 'wood' ? 1350 : 3100;
  source.connect(tone).connect(gain);
  if (context.createStereoPanner) {
    const panner = context.createStereoPanner();
    panner.pan.value = pan;
    gain.connect(panner).connect(bus);
  } else gain.connect(bus);
  source.start();
}

// A panel sparking after a wrong switch: a short crackle of filtered noise bursts, no sudden loud peak.
let sparkSample;
export function playSpark(strength = 1, pan = 0) {
  if (!enabled || context?.state !== 'running') return;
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
  const source = context.createBufferSource();
  source.buffer = sparkSample;
  const filter = context.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = 1800;
  const gain = context.createGain();
  gain.gain.value = strength * 0.22;
  source.connect(filter).connect(gain);
  if (context.createStereoPanner) {
    const panner = context.createStereoPanner();
    panner.pan.value = pan;
    gain.connect(panner).connect(bus);
  } else gain.connect(bus);
  source.start();
}
