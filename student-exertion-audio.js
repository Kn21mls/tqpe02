// A single local pulse for crossing the existing stamina threshold. Never queues or changes locomotion.
export function shouldPlayStudentExhale(before, after, horizontalDistance, {sprint, studentOnFoot}) {
  return sprint && studentOnFoot && horizontalDistance > .003 && before > 0 && after === 0;
}

// An unvoiced rush of air with a soft onset, faster release and no pitched component.
// A light, bounded noise sample is synthesized lazily once by the school mixer.
export function fillStudentExhale(data) {
  let seed = 493, low = 0, dc = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / Math.max(1, data.length - 1);
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1;
    low += .16 * (noise - low);
    dc += .017 * (low - dc);
    const envelope = Math.min(t * 7, 1) * (1 - t) ** 1.8;
    data[i] = (low - dc) * envelope;
  }
}
