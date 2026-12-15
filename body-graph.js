// The local body is driven by a few smoothed weights instead of a pile of flags: each one rises
// and falls on its own clock, so a landing, a reach or a pick-up blends into the walk cycle
// instead of snapping.
const rates = {crouch: 14, air: 12, carry: 10, run: 8, reach: 18, land: 16};
const landTime = .28, reachTime = .34;

function approach(value, target, rate, dt) {
  if (Math.abs(value - target) < .002) return target;
  return value + (target - value) * (1 - Math.exp(-rate * dt));
}

export function createBodyGraph() {
  const weights = {crouch: 0, air: 0, carry: 0, run: 0, reach: 0, land: 0};
  let landing = 0, reaching = 0;
  return {
    weights,
    // A short reach of the right arm: opening a door, picking something up.
    reach() { reaching = reachTime; },
    cancelReach() { reaching = weights.reach = 0; },
    reset() {
      for (const key of Object.keys(weights)) weights[key] = 0;
      landing = reaching = 0;
    },
    update(dt, {grounded, wasGrounded, crouched, running, carrying}) {
      if (grounded && !wasGrounded) landing = landTime;
      landing = Math.max(0, landing - dt);
      reaching = Math.max(0, reaching - dt);
      // The landing weight swells and relaxes: an impact dip rather than a plateau.
      const impact = landing > 0 ? Math.sin(Math.PI * (1 - landing / landTime)) : 0;
      weights.crouch = approach(weights.crouch, crouched && grounded ? 1 : 0, rates.crouch, dt);
      weights.air = approach(weights.air, grounded ? 0 : 1, rates.air, dt);
      weights.carry = approach(weights.carry, carrying ? 1 : 0, rates.carry, dt);
      weights.run = approach(weights.run, running && grounded ? 1 : 0, rates.run, dt);
      weights.reach = approach(weights.reach, reaching > 0 ? 1 : 0, rates.reach, dt);
      weights.land = approach(weights.land, impact, rates.land, dt);
      return weights;
    },
  };
}
