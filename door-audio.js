// Reuse one short synthesized sample per direction. The opening sound leads
// with a latch and follows with quiet, uneven hinge friction; the closing
// sound ends with a distinct low thud. Neither is an extra game/noise event.
export const doorSoundSeconds = .24;

export function fillDoorSound(data, rate, open) {
  let seed = 7441, filteredNoise = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    filteredNoise += (seed / 0x80000000 - 1 - filteredNoise) * .19;
    const friction = Math.max(0, Math.sin(Math.PI * Math.min(1, t / (open ? .23 : .125))));
    const joint = Math.sin(t * 2 * Math.PI * (151 - t * 245) + Math.sin(t * 79) * .8)
      + .32 * Math.sin(t * 2 * Math.PI * (310 - t * 490));
    const creak = friction ** 2 * (.52 + .48 * Math.sin(t * 86 + .2) ** 2)
      * ((open ? .14 : .055) * joint + .12 * filteredNoise);
    const event = open ? t : t - .125;
    const stop = event < 0 ? 0 : Math.min(1, event * 1100) * (
      (open ? .29 : .30) * Math.sin(event * 2 * Math.PI * (open ? 520 : 460)) * Math.exp(-event * 91)
      + (open ? .09 : .43) * Math.sin(event * 2 * Math.PI * (open ? 132 : 94)) * Math.exp(-event * 44));
    data[i] = creak + stop;
  }
}
