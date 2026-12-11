export const hoopChallengeTarget = 3;
export const hoopChallengeSeconds = 60;
const key = 'nis-hoop-challenge-best-ms';
const limitMs = hoopChallengeSeconds * 1000;

export function createHoopChallenge(storage = () => globalThis.localStorage) {
  let phase = 'idle', hits = 0, elapsed = 0, best = readBest();

  function readBest() {
    try {
      const saved = Number(storage()?.getItem(key));
      return Number.isInteger(saved) && saved > 0 && saved < limitMs ? saved : null;
    } catch { return null; }
  }
  function saveBest(finish) {
    const saved = readBest();
    const previous = Math.min(saved ?? Infinity, best ?? Infinity);
    best = Math.min(finish, previous);
    if (finish >= previous) return;
    try { storage()?.setItem(key, String(finish)); } catch {}
  }
  const remaining = () => Math.ceil(Math.max(0, hoopChallengeSeconds - elapsed));
  const state = () => ({phase, hits, remainingSeconds: remaining(),
    elapsedMs: Math.max(1, Math.round(elapsed * 1000)), bestMs: best});

  return {
    state,
    start() { phase = 'running'; hits = 0; elapsed = 0; },
    cancel() { phase = 'idle'; hits = 0; elapsed = 0; },
    // The tour calls this with its active game clock, never during pause.
    tick(seconds) {
      if (phase !== 'running' || !Number.isFinite(seconds) || seconds <= 0) return false;
      const before = remaining();
      elapsed = Math.min(hoopChallengeSeconds, elapsed + seconds);
      if (elapsed >= hoopChallengeSeconds) phase = 'expired';
      return remaining() !== before || phase === 'expired';
    },
    score() {
      if (phase !== 'running') return false;
      if (++hits >= hoopChallengeTarget) {
        phase = 'completed';
        saveBest(Math.min(limitMs - 1, state().elapsedMs));
      }
      return true;
    },
  };
}
