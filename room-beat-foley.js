// Original, single-contact sounds; no recorded voice or borrowed samples.
// A weighted heel plus delayed scuff is intentionally unlike either mover's
// regular step bank. The soft metal tick belongs to the room, not a footfall.
export function roomBeatPCM(kind, sampleRate, variant = 0) {
  const sole = kind === 'step';
  const data = new Float32Array(Math.ceil(sampleRate * (sole ? .46 : .28)));
  const shift = variant ? .93 : 1;
  let seed = 2911 + variant, grain = 0;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    grain += .31 * (seed / 2147483648 - 1 - grain);
    const t = i / sampleRate, a = 2 * Math.PI * t * shift;
    if (sole) {
      const s = Math.max(0, t - (variant ? .12 : .17));
      const heel = Math.min(1, 150 * t) * Math.exp(-26 * t);
      const drag = Math.min(1, 42 * s) * Math.exp(-17 * s);
      data[i] = heel * (.54 * Math.sin(111 * a) + .24 * Math.sin(183 * a) + .26 * grain)
        + drag * (.66 * grain + .10 * Math.sin(312 * a));
    } else {
      const click = Math.min(1, 250 * t) * Math.exp(-55 * t);
      data[i] = click * (.53 * Math.sin(449 * a) + .34 * grain) +
        Math.min(1, 96 * t) * Math.exp(-23 * t) * .16 * Math.sin(728 * a);
    }
    data[i] *= Math.min(1, (data.length - 1 - i) / (.018 * sampleRate));
  }
  return data;
}
