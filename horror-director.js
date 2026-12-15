// One opportunity per 45–90 active seconds, with an optional longer opening
// for Free Play. An obstructed point or muted voice consumes the opportunity.
// Never turn a missed or unheard cue into a guaranteed appearance.
export function createHorrorDirector({tryCue, trySound, random = Math.random, opening = 0}) {
  const interval = () => 45 + 45 * random();
  let remaining = opening || interval();
  let quiet = 0, pending = 0, cooldown = 0, disposed = false;
  let elapsed = 0, older = -Infinity, latest = -Infinity;

  return {
    update(dt, eligible, intensity = 1) {
      if (disposed || !Number.isFinite(dt) || dt <= 0) return false;
      elapsed += dt;
      quiet = eligible ? quiet + dt : 0;
      cooldown = Math.max(0, cooldown - dt);
      pending = Math.max(0, pending - dt);
      remaining -= dt;
      if (remaining <= 0) {
        // A busy frame should not discard the entire window. Keep the option
        // briefly, not the cue: no rolls until the next quiet period.
        remaining = interval();
        pending = cooldown > 0 || !intensity ? 0 : 14;
      }
      if (!intensity) pending = 0;
      if (pending <= 0 || !eligible || quiet < 4) return false;
      pending = 0;
      // One draw, disjoint outcomes. Never chain a voice with a visual.
      const roll = random();
      if (roll < .08 && intensity === 1) {
        // At most two visual reservations in any 15 minutes. A reservation
        // is an upper bound, not proof that a player saw a submitted mesh.
        if (elapsed - older < 900 || !tryCue()) return false;
        older = latest;
        latest = elapsed;
      } else if (roll >= .22 * intensity || !trySound?.()) return false;
      quiet = 0;
      cooldown = 120;
      return true;
    },
    noteActivity() { quiet = 0; },
    dispose() { disposed = true; }
  };
}
