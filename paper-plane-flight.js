// The soft deadline controls a real flight, not a race against a slow renderer.
// Grant a modest amount of solver time before it can end an otherwise valid glide.
// The hard budget still releases a stalled plane and is never achievement evidence.
const softWallMs = 6500;
const hardWallMs = 20_000;
const solverGraceSeconds = 1.25;

export function planeFlightEnd(solverAge, wallAge, speedLoss, speed) {
  // Real solver endings take precedence over the diagnostic wall clock.
  if (speedLoss > .65) return 'impact';
  if (solverAge + 1e-9 >= 7) return 'solver-budget';
  if (solverAge > .6 && speed < .9) return 'stopped';
  if (wallAge >= hardWallMs) return 'watchdog';
  if (wallAge > softWallMs && solverAge >= solverGraceSeconds) return 'paced-budget';
  return null;
}
