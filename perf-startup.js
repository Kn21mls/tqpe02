// Timing from the real first WebGL submission, independent of active-frame
// filtering. A callback is not proof the compositor presented a frame.
export function createStartupTrace() {
  let started, submitted, passes, firstCallback, firstActiveCallbackMs, sawHiddenBeforeActive, programsBefore, programsAfter;
  const waiting = () => submitted !== undefined && firstActiveCallbackMs === undefined;
  const round = ms => Math.round(ms * 1000) / 1000;
  return {
    reset() {
      started = submitted = passes = firstCallback = firstActiveCallbackMs = programsBefore = programsAfter = undefined;
      sawHiddenBeforeActive = false;
    },
    begin(now, hidden, programs = null) {
      started = now;
      submitted = passes = firstCallback = firstActiveCallbackMs = programsAfter = undefined;
      programsBefore = programs;
      sawHiddenBeforeActive = Boolean(hidden);
    },
    passes(row) {
      if (started !== undefined && submitted === undefined) passes = row;
    },
    end(now, programs = null) {
      if (started === undefined) return;
      submitted = now;
      programsAfter = programs;
    },
    get waiting() { return waiting(); },
    visibilityChanged(hidden) {
      if (waiting() && hidden) sawHiddenBeforeActive = true;
    },
    callback(now, {paused, hidden}) {
      if (!waiting()) return;
      const delayMs = round(now - submitted);
      firstCallback ??= {delayMs, paused: Boolean(paused), hidden: Boolean(hidden)};
      if (hidden) sawHiddenBeforeActive = true;
      if (!paused && !hidden) firstActiveCallbackMs = delayMs;
    },
    snapshot() {
      if (submitted === undefined) return null;
      return {
        cpuSubmitMs: round(submitted - started),
        cpuPasses: passes ?? null,
        programsBefore, programsAfter,
        firstCallback: firstCallback ?? null,
        firstActiveCallbackMs: firstActiveCallbackMs ?? null,
        sawHiddenBeforeActive,
      };
    },
  };
}
