import {soundFader} from './sound-mix.js';

// Send the slow ballast wobble through the fading output rather than into its
// gain parameter. The output can then go completely quiet on hide or mute.
export function createMenuHum(audio, level = 1) {
  const master = audio.createGain();
  master.gain.value = 0;
  const wobble = audio.createGain();
  wobble.gain.value = 1;
  const filter = audio.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 520;
  const sources = [[100, .5], [150, .22], [300, .06]].map(([frequency, level]) => {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = frequency === 100 ? 'sine' : 'triangle';
    oscillator.frequency.value = frequency;
    gain.gain.value = level;
    oscillator.connect(gain).connect(filter);
    oscillator.start();
    return {oscillator, gain};
  });
  const lfo = audio.createOscillator(), lfoGain = audio.createGain();
  lfo.frequency.value = .18;
  lfoGain.gain.value = .004 / .03; // Same settled .03 ± .004 output envelope.
  lfo.connect(lfoGain).connect(wobble.gain);
  lfo.start();
  filter.connect(wobble).connect(master).connect(audio.destination);
  master.gain.setTargetAtTime(.03 * level, audio.currentTime, 1.4);
  return {master, wobble, filter, sources, lfo, lfoGain};
}

// The menu owns a single, reusable audio graph. Freeze it during loading,
// gameplay and backgrounding rather than layering new lamps over old tails.
export function createMenuOutput(audio, transport) {
  let lamp, tape, ambience = 0, clicks = 0;
  // Element.volume is not a reliable attenuator on mobile Safari. If Web
  // Audio cannot route the clip, keep the lamp but never play it unscaled.
  try {
    const output = audio.createGain();
    output.gain.value = 0;
    audio.createMediaElementSource(transport).connect(output).connect(audio.destination);
    tape = output;
  } catch {}

  function update(open, mix) {
    const master = open ? soundFader(mix.master) : 0;
    const nextLamp = master * soundFader(mix.ambience);
    const nextClick = tape ? master * soundFader(mix.interface) : 0;
    const wasOn = ambience > 0 || clicks > 0;
    const now = audio.currentTime;
    if (nextLamp && !lamp) lamp = createMenuHum(audio, nextLamp);
    else if (lamp && nextLamp !== ambience) {
      const gain = lamp.master.gain;
      gain.cancelScheduledValues(now);
      // On an immediate resume the audio clock might not have advanced:
      // cancelling events at "now" can also cancel the previous zero.
      if (!nextLamp || !ambience) gain.setValueAtTime(0, now);
      if (nextLamp) gain.setTargetAtTime(.03 * nextLamp, now, ambience ? .075 : 1.4);
    }
    if (tape && nextClick !== clicks) {
      if (!nextClick) transport.pause();
      tape.gain.setValueAtTime(.27 * nextClick, now);
    }
    ambience = nextLamp;
    clicks = nextClick;
    // Request the opposite transition even if the previous one hasn't
    // settled yet, e.g. a fast back/forward through the loading screen.
    if (ambience || clicks) {
      if (!wasOn || audio.state !== 'running') audio.resume().catch(() => {});
    } else if (wasOn || audio.state === 'running') audio.suspend().catch(() => {});
  }

  function click(rate) {
    if (!clicks) return;
    transport.currentTime = 0;
    transport.playbackRate = rate;
    transport.play().catch(() => {});
  }
  return {update, click};
}

export function stopMenuHum(audio, {master, wobble, filter, sources, lfo, lfoGain}) {
  const now = audio.currentTime;
  const stopAt = now + .8;
  const sourcesEnded = () => {
    for (const {oscillator, gain} of sources) {
      oscillator.disconnect();
      gain.disconnect();
    }
    lfo.disconnect();
    lfoGain.disconnect();
    filter.disconnect();
    wobble.disconnect();
    master.disconnect();
  };
  lfo.onended = sourcesEnded;
  master.gain.setTargetAtTime(0, now, .13);
  // Audio-clock stops still happen on time in a background tab with throttled JS timers.
  for (const {oscillator} of sources) oscillator.stop(stopAt);
  lfo.stop(stopAt);
}
