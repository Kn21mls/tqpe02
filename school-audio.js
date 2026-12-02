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
    const sample = context.createBuffer(1, Math.floor(context.sampleRate * 0.22), context.sampleRate);
    const buffer = sample.getChannelData(0);
    let low = 0;
    for (let i = 0; i < buffer.length; i++) {
      const t = i / context.sampleRate;
      const noise = Math.random() * 2 - 1;
      low += (noise - low) * 0.20;
      const attack = Math.min(1, t * 350);
      const heel = Math.sin(t * Math.PI * (156 + variant * 7)) * Math.exp(-t * 55);
      const sole = Math.exp(-Math.abs(t - 0.061) * 32);
      buffer[i] = attack * (heel * 0.52 + low * (Math.exp(-t * 30) + sole * 0.44));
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
