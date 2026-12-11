// PointerEvent timeStamp shares requestAnimationFrame/performance.now()'s monotonic
// origin. Use input time, not the time at which a busy renderer lets JS handle it.
// Synthetic zero, old epoch-based timestamps and future stamps fall back to now.
export function itemPointerTime(stamp, now) {
  return Number.isFinite(stamp) && stamp > 0 && stamp <= now ? stamp : now;
}

export const throwHoldMs = 180;
export function itemPointerRelease(pressedAt, stamp, now) {
  const releasedAt = Math.max(pressedAt, itemPointerTime(stamp, now));
  return {releasedAt, quick: releasedAt - pressedAt < throwHoldMs};
}
