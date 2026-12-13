// The physics body owns orientation throughout flight; these are initial velocities only.
export function bottleFlipLaunch(direction, charge) {
  const power = Math.max(0, Math.min(1, charge));
  const length = Math.hypot(direction.x, direction.z);
  const x = length > .0001 ? direction.x / length : 0;
  const z = length > .0001 ? direction.z / length : -1;
  const travel = .8 + 1.3 * power;
  const spin = 47.4 + 30 * power;
  return {
    linear: {x: x * travel, y: 1.25 + 1.85 * power, z: z * travel},
    angular: {x: z * spin, y: 0, z: -x * spin},
  };
}

export function bottleUpright(rotation) {
  // Vertical component of the bottle's local +Y (cap) axis in world space.
  return 1 - 2 * (rotation.x ** 2 + rotation.z ** 2);
}

export function createBottleFlip(best = 0) {
  let record = Number.isSafeInteger(best) && best > 0 ? best : 0;
  let streak = 0, outcome = null, attempt = null;
  const state = () => ({streak, best: record, outcome});

  function finish(success) {
    attempt = null;
    outcome = success ? 'landed' : 'missed';
    streak = success ? streak + 1 : 0;
    record = Math.max(record, streak);
    return state();
  }

  return {
    state,
    active: () => attempt?.bottle ?? null,
    start(bottle) {
      if (attempt) finish(false);
      outcome = 'flight';
      attempt = {bottle, age: 0, still: 0, inverted: false};
      return state();
    },
    cancel(bottle) {
      return attempt?.bottle === bottle ? finish(false) : null;
    },
    update(dt, {upright, supported, speed, spin}) {
      if (!attempt) return null;
      attempt.age += dt;
      attempt.inverted ||= upright <= -.35;
      const settled = supported && speed <= .11 && spin <= .22;
      attempt.still = settled ? attempt.still + dt : 0;
      if (attempt.still >= .3) return finish(attempt.inverted && upright >= .956);
      if (attempt.age >= 6) return finish(false);
      return null;
    },
  };
}
