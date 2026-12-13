export const hoopChallengeTarget = 3;
export const hoopChallengeSeconds = 60;
const key = 'nis-hoop-challenge-best-ms';
const limitMs = hoopChallengeSeconds * 1000;

export function createHoopChallenge(storage = () => globalThis.localStorage, now = () => performance.now()) {
  let phase = 'idle', hits = 0, elapsed = 0, best = readBest();
  let active = false, sampledAt = null;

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
  const remaining = () => Math.ceil(Math.max(0, limitMs - elapsed) / 1000);
  const state = () => ({phase, hits, remainingSeconds: remaining(),
    elapsedMs: Math.max(1, Math.round(elapsed)), bestMs: best});

  function tick() {
    if (!active || phase !== 'running') return false;
    const stamp = now();
    if (!Number.isFinite(stamp)) return false;
    if (sampledAt === null) { sampledAt = stamp; return false; }
    if (stamp <= sampledAt) return false;
    const before = remaining();
    elapsed = Math.min(limitMs, elapsed + stamp - sampledAt);
    sampledAt = stamp;
    if (elapsed >= limitMs) phase = 'expired';
    return remaining() !== before || phase === 'expired';
  }

  return {
    state,
    prepare() { phase = 'ready'; hits = 0; elapsed = 0; sampledAt = null; },
    start() { phase = 'running'; hits = 0; elapsed = 0; sampledAt = null; tick(); },
    cancel() { phase = 'idle'; hits = 0; elapsed = 0; sampledAt = null; },
    // Flush the currently active interval before pause/hide; a return starts
    // a new interval rather than charging any hidden or paused wall time.
    setActive(playing) {
      if (active === playing) return false;
      const changed = tick();
      active = playing;
      sampledAt = null;
      return tick() || changed;
    },
    tick,
    score() {
      if (!active || phase !== 'running') return false;
      if (tick() && phase === 'expired') return true; // refresh the expired HUD, not a point.
      if (++hits >= hoopChallengeTarget) {
        phase = 'completed';
        saveBest(Math.min(limitMs - 1, state().elapsedMs));
      }
      return true;
    },
  };
}
