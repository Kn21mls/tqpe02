// Derive bounded sound cues from measured furniture motion, never input/throttle.
const floor = {
  hard: {cutoff: 2150, rate: 1, gain: .85},
  soft: {cutoff: 630, rate: .8, gain: .37},
  wood: {cutoff: 1120, rate: .91, gain: .72},
};
const clamp = (n, lo, hi) => Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : lo;

export function createFurnitureAudioCues() {
  const cues = new Map();
  return {
    clear() { cues.clear(); },
    update(id, now, sample, emit) {
      if (typeof id !== 'string' || !id || !Number.isFinite(now)) return;
      if (sample == null) { cues.delete(id); return; }
      const {world, surface} = sample;
      if (!Array.isArray(world) || world.length !== 3 || !world.every(Number.isFinite)) return;
      let cue = cues.get(id);
      if (!cue) {
        if (cues.size >= 16) cues.delete(cues.keys().next().value);
        cue = {moving: false, speed: 0, scrapeAt: -Infinity, transientAt: -Infinity, strained: false};
        cues.set(id, cue);
      }
      const material = Object.hasOwn(floor, surface) ? floor[surface] : floor.hard;
      const speed = clamp(sample.speed, 0, 5), effort = clamp(sample.effort, 0, 1);
      const impact = clamp(sample.impact, 0, 1), mass = Math.sqrt(clamp(sample.mass, 20, 100) / 40);
      const moving = speed >= (cue.moving ? .055 : .085);
      const point = {x: world[0], y: world[1], z: world[2]};
      function sound(kind, volume, rate, cutoff) {
        emit({kind, volume, rate, cutoff, point});
      }
      if (now >= cue.transientAt) {
        if (impact >= .18) {
          cue.transientAt = now + 200;
          sound('impact', Math.min(.24, impact * .20 * mass), material.rate * (1.06 - .15 * impact), material.cutoff * .82);
        } else if (!cue.moving && moving) {
          cue.transientAt = now + 230;
          sound('start', Math.min(.10, (.038 + effort * .045) * mass) * material.gain, material.rate, material.cutoff);
        } else if (cue.moving && !moving && cue.speed >= .15) {
          cue.transientAt = now + 260;
          sound('stop', Math.min(.07, cue.speed * .06 * mass) * material.gain, material.rate * .82, material.cutoff * .65);
        }
      }
      if (!sample.blocked) cue.strained = false;
      if (sample.blocked && !cue.strained && !moving && now >= cue.transientAt) {
        cue.strained = true;
        cue.transientAt = now + 450;
        sound('strain', .075 * mass, .97, 1450);
      }
      if (moving && now >= cue.scrapeAt) {
        cue.scrapeAt = now + 210;
        sound('scrape', Math.min(.10, (.03 + speed * .035 + effort * .023) * mass) * material.gain,
          material.rate * clamp(.88 + speed * .17, .88, 1.25), material.cutoff);
      }
      cue.moving = moving;
      cue.speed = speed;
    },
  };
}

// Reusable, deterministic textures; no sound assets or new continuous audio nodes.
export function fillFurnitureSample(data, rate, kind) {
  const scrape = kind === 'scrape', start = kind === 'start', hard = kind === 'impact';
  let seed = 4411, grain = 0;
  const duration = data.length / rate;
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    grain += (seed / 0x80000000 - 1 - grain) * (hard ? .31 : .19);
    if (kind === 'strain') {
      // Short flex of the frame followed by a softer exhale. No rubbing at rest.
      const phase = t / duration;
      const flex = Math.sin(2*Math.PI*t*(192-83*phase)+.37*Math.sin(72*t));
      data[i] = Math.sin(Math.PI*phase)**2 * (.34*flex*Math.exp(-3*phase) + .52*grain);
      continue;
    }
    const amp = scrape ? Math.sin(Math.PI * t / duration) ** .7 : Math.min(1, t * 450) * Math.exp(-t * (hard ? 26 : 15));
    const tone = hard ? Math.sin(t * 2 * Math.PI * 83) * .58
      : start ? Math.sin(t * 2 * Math.PI * (132 + 260 * t)) * .20 : Math.sin(t * 2 * Math.PI * 109) * .10;
    data[i] = amp * (tone + grain * (scrape ? .56 : .39));
  }
}
