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

export function playStep(strength = 1, pan = 0) {
  if (!enabled || context?.state !== 'running') return;
  const source = context.createBufferSource();
  source.buffer = steps[Math.floor(Math.random() * steps.length)];
  source.playbackRate.value = 0.91 + Math.random() * 0.19;
  const gain = context.createGain();
  gain.gain.value = strength * 0.34;
  source.connect(gain);
  if (context.createStereoPanner) {
    const panner = context.createStereoPanner();
    panner.pan.value = pan;
    gain.connect(panner).connect(bus);
  } else gain.connect(bus);
  source.start();
}

export function playMonitorScare() {
  if (!enabled || context?.state !== 'running') return;
  const sample = context.createBuffer(1, Math.floor(context.sampleRate * .48), context.sampleRate);
  const data = sample.getChannelData(0);
  let roughness = 0, phase = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / context.sampleRate;
    roughness += ((Math.random() * 2 - 1) - roughness) * .23;
    phase += 2 * Math.PI * (100 + 125 * Math.exp(-t * 10)) / context.sampleRate;
    const envelope = Math.min(1, t * 65) * Math.exp(-t * 7.3);
    data[i] = envelope * (.38 * Math.sin(phase) + .28 * Math.sin(phase * 2.11) + roughness * .71);
  }
  const source = context.createBufferSource();
  source.buffer = sample;
  const gain = context.createGain();
  gain.gain.value = .36;
  source.connect(gain).connect(bus);
  source.start();
}
