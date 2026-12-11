// One bounded opportunity per 45–90 seconds of active Free Play. The 8% roll
// is a ceiling: an unsuitable location or busy player never forces a cue.
export function createHorrorDirector({tryCue, random = Math.random}) {
  const interval = () => 45 + 45 * random();
  let remaining = interval();
  let quiet = 0, cooldown = 0, disposed = false;

  return {
    update(dt, eligible) {
      if (disposed || !Number.isFinite(dt) || dt <= 0) return false;
      quiet = eligible ? quiet + dt : 0;
      cooldown = Math.max(0, cooldown - dt);
      remaining -= dt;
      if (remaining > 0) return false;
      // No catch-up attempts after a suspended tab or on a missed cue.
      remaining = interval();
      if (!eligible || quiet < 4 || cooldown > 0 || random() >= .08 || !tryCue()) return false;
      quiet = 0;
      cooldown = 120;
      return true;
    },
    noteActivity() { quiet = 0; },
    dispose() { disposed = true; }
  };
}
