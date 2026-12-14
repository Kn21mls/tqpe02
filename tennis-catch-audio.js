export const tennisCatchSeconds = .118;

// First a soft ball compression, then a quieter cuff/felt brush as the fingers
// close. Two authored procedural variants; no pitched confirmation or extra
// collision transient from the wall, racquet, or floor.
export function fillTennisCatch(data, sampleRate, variant = 0) {
  let seed = variant ? 29381 : 78217;
  let broad = 0, felt = 0;
  const pulseHz = variant ? 172 : 201;
  const brushAt = variant ? .018 : .025;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const raw = seed / 2147483648 - 1;
    broad += .28 * (raw - broad);
    felt += .063 * (raw - felt);
    const t = i / sampleRate;
    const attack = Math.min(1, t / .005);
    const thud = (.29 * Math.sin(2 * Math.PI * pulseHz * t) + .24 * felt) * Math.exp(-t * 89);
    const hand = Math.max(0, t - brushAt);
    const brush = .54 * (broad - felt) * Math.min(1, hand / .012) * Math.exp(-hand * 43);
    data[i] = (attack * thud + brush) * Math.min(1, Math.max(0, (tennisCatchSeconds - t) / .018));
  }
}

// The existing drill owns physical acceptance and remains the only source of
// truth. A reset can also change its HUD, but it can never emit the hand cue.
export function observeTennisCatch(drill, event, play) {
  if (!drill?.observe(event)) return false;
  if (event === 'clean') play?.();
  return true;
}
