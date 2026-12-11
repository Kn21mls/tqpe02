// One bounded opportunity per 45–90 seconds of active Free Play. The 8% roll
// is a ceiling: an unsuitable location or busy player never forces a cue.
export function createHorrorDirector({tryCue, random = Math.random}) {
  const interval = () => 45 + 45 * random();
  let remaining = interval();
  let quiet = 0, pending = 0, cooldown = 0, disposed = false;

  return {
    update(dt, eligible) {
      if (disposed || !Number.isFinite(dt) || dt <= 0) return false;
      quiet = eligible ? quiet + dt : 0;
      cooldown = Math.max(0, cooldown - dt);
      pending = Math.max(0, pending - dt);
      remaining -= dt;
      if (remaining <= 0) {
        // A busy frame should not discard the entire window. Keep the option
        // briefly, not the cue: no rolls until the next quiet period.
        remaining = interval();
        pending = cooldown > 0 ? 0 : 14;
      }
      if (pending <= 0 || !eligible || quiet < 4) return false;
      pending = 0;
      // A failed roll or obstructed geometry consumes the window.
      if (random() >= .08 || !tryCue()) return false;
      quiet = 0;
      cooldown = 120;
      return true;
    },
    noteActivity() { quiet = 0; },
    dispose() { disposed = true; }
  };
}
