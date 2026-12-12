export const tennisVolleyGoal = 3;
export const tennisVolleyMaxTimeMs = 600_000;
export const tennisVolleyEnabled = query => new URLSearchParams(query).get('tennisVolley') === '1';
const bestKey = 'nis-tennis-clean-volley-best-ms';
const validTime = ms => Number.isSafeInteger(ms) && ms > 0 && ms <= tennisVolleyMaxTimeMs;

// A throw must begin during this optional drill, then return from a wall and
// be caught before support. The time trial starts at the first qualifying launch.
export function createTennisVolley({storage = () => globalThis.localStorage, now = () => performance.now(),
  onFinish, playing = true} = {}) {
  let phase = 'idle', catches = 0, pending = false;
  let elapsed = 0, since = null, started = false, finishMs = null, bestMs = readBest();

  function readBest() {
    try {
      const value = storage()?.getItem(bestKey);
      if (typeof value !== 'string' || !/^\d{1,6}$/.test(value)) return null;
      const ms = Number(value);
      return validTime(ms) ? ms : null;
    } catch { return null; }
  }
  function resetClock() { elapsed = 0; since = finishMs = null; started = false; }
  function reset(next) { phase = next; catches = 0; pending = false; resetClock(); }
  function resumeClock() {
    const stamp = now();
    since = Number.isFinite(stamp) ? stamp : null;
  }
  function stopClock() {
    if (since === null) return;
    const stamp = now();
    if (Number.isFinite(stamp) && stamp >= since) elapsed += stamp - since;
    since = null;
  }
  function finish() {
    phase = 'completed';
    stopClock();
    const rounded = Math.round(elapsed);
    if (validTime(rounded)) {
      finishMs = rounded;
      const previous = Math.min(bestMs ?? Infinity, readBest() ?? Infinity);
      bestMs = Math.min(rounded, previous);
      if (rounded < previous) {
        try { storage()?.setItem(bestKey, String(rounded)); } catch {}
      }
    }
    onFinish?.({phase, catches});
  }
  return {
    start: () => reset('running'),
    cancel: () => reset('idle'),
    state: () => ({phase, catches}),
    record: () => ({finishMs, bestMs}),
    setActive(active) {
      if (active === playing) return;
      playing = active;
      if (!playing) stopClock();
      else if (phase === 'running' && started) resumeClock();
    },
    observe(event) {
      if (phase !== 'running') return false;
      if (event === 'reset') {
        const changed = catches !== 0;
        catches = 0;
        pending = false;
        resetClock();
        return changed;
      }
      if (!playing) return false;
      if (event === 'launch') {
        if (pending) return false; // one physical throw, one pending catch
        pending = true;
        if (!started) { started = true; resumeClock(); }
        return false;
      }
      if (event !== 'clean' || !pending) return false;
      pending = false;
      if (++catches >= tennisVolleyGoal) finish();
      return true;
    },
  };
}
