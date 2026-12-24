import {huntShade, storey} from './after-hours-field.js';

// Lamps sink around the Hall Monitor and come back behind him. Light only: the
// AI, the rules and the network never read it, and it says nothing his feet
// do not already say. Solo Hunt only; online he is a player.
const depth = {patrol: .9, retreat: .9, check: .95, search: .95, chase: 1};
const near = 4.2, far = 8.4;
const ease = (from, to, dt, rate) => from + (to - from) * (1 - Math.exp(-dt * rate));

export function createHuntLights(shade = huntShade.value) {
  let clock = 0, power = 0, level = -1;
  function reset() {
    const lit = shade.w > 0;
    clock = power = 0;
    level = -1;
    shade.set(0, 0, -1, 0);
    return lit;
  }
  return {
    reset,
    update(dt, feet, mode, calm = false) {
      if (!(dt > 0)) return;
      clock += Math.min(dt, .1);
      const floor = storey(feet.y + 1);
      // A new storey starts lit: darkness never jumps through the slab.
      if (floor !== level) { level = floor; power = 0; }
      power = ease(power, depth[mode] ?? 0, Math.min(dt, .1), 2.6);
      // The ring shivers slowly, well under any strobe. Calm keeps it still.
      const shiver = calm ? 0 : .55 * Math.sin(clock * 5.3) * Math.sin(clock * 1.7) + .3 * Math.sin(clock * 9.1 + 2 * Math.sin(clock * .9));
      // The spot is stored with its reach folded into the storey's fraction.
      shade.set(feet.x, feet.z, floor + .5 + shiver * .1, power);
    },
    // How dark the lamps over this point are, for their hum.
    at(point) {
      if (!shade.w || storey(point.y) !== level) return 0;
      const t = Math.max(0, Math.min(1, (Math.hypot(point.x - shade.x, point.z - shade.y) - near) / (far - near)));
      return shade.w * (1 - t * t * (3 - 2 * t));
    }
  };
}
