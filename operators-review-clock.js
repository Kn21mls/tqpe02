// Schedule from the shared room timestamp, not from each browser's receipt of
// the clip. Replayed snapshots must not rewind the world or restart actors.
export function createOperatorsReviewClock() {
  let signature, serverTime, receivedAt, start, offset;
  function clear() { signature = null; }
  function observe(view, now, stamp) {
    if (!view) { clear(); return false; }
    const next = JSON.stringify([view.clip, view.at, view.delay, view.by, view.offset, view.cut]);
    if (next === signature) {
      // Catch up if a delayed initial snapshot left this viewer substantially
      // behind. Never use a delayed snapshot to move the playhead backward.
      if (now - (serverTime + stamp - receivedAt) > 250) {
        serverTime = now;
        receivedAt = stamp;
      }
      return false;
    }
    signature = next;
    serverTime = now;
    receivedAt = stamp;
    start = view.at + (view.delay ?? 0);
    offset = view.offset ?? 0;
    return true;
  }
  function elapsed(stamp) {
    return signature == null ? null : serverTime + stamp - receivedAt - start;
  }
  function position(stamp) {
    const time = elapsed(stamp);
    return time == null || time < 0 ? null : time + offset;
  }
  return {clear, observe, elapsed, position};
}
