// A short sole impact followed by a filtered scuff, generated on the device.
let ctx, noise, distance = 0, side = false;
let enabled = true;
try { enabled = localStorage.stepSound !== 'off'; } catch {}
export function unlockSteps() {
  if (!enabled) return;
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    ctx ??= new Audio();
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    if (!noise) {
      noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * .14), ctx.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
  } catch {}
}
export function stepSoundEnabled() { return enabled; }
export function toggleSteps() {
  enabled = !enabled;
  try { localStorage.stepSound = enabled ? 'on' : 'off'; } catch {}
  if (enabled) unlockSteps();
  return enabled;
}
export function resetSteps() { distance = 0; }
export function step(metres, running) {
  if (!enabled || ctx?.state !== 'running' || !noise || !metres) return;
  distance += metres;
  const length = running ? .82 : .63;
  if (distance < length) return;
  distance %= length;
  side = !side;
  const t = ctx.currentTime, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
  const thud = ctx.createOscillator(), bass = ctx.createGain(), gain = ctx.createGain();
  source.buffer = noise;
  filter.type = 'lowpass'; filter.frequency.value = (side ? 1450 : 1220) * (.9 + Math.random() * .2);
  gain.gain.setValueAtTime(.001,t); gain.gain.exponentialRampToValueAtTime(running ? .16 : .10,t+.008);
  gain.gain.exponentialRampToValueAtTime(.001,t+.105);
  thud.frequency.setValueAtTime(side ? 100 : 91,t); thud.frequency.exponentialRampToValueAtTime(45,t+.085);
  bass.gain.setValueAtTime(.001,t); bass.gain.exponentialRampToValueAtTime(running ? .20 : .12,t+.006);
  bass.gain.exponentialRampToValueAtTime(.001,t+.110);
  source.connect(filter).connect(gain).connect(ctx.destination);
  thud.connect(bass).connect(ctx.destination);
  source.start(t); thud.start(t); thud.stop(t+.12);
  source.onended = () => {source.disconnect();filter.disconnect();gain.disconnect();};
  thud.onended = () => {thud.disconnect();bass.disconnect();};
}
