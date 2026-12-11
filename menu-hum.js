// Send the slow ballast wobble through the fading output rather than into its
// gain parameter. The output can then go completely quiet on hide or mute.
export function createMenuHum(audio) {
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
  master.gain.setTargetAtTime(.03, audio.currentTime, 1.4);
  return {master, wobble, filter, sources, lfo, lfoGain};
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
