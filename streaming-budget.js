// Optional texture detail must yield to the player's frame. There is no
// repeating timer or idle callback: the live game requests at most one item
// after a short window of responsive frames, then reevaluates its position.
export function streamDetailsAllowed(quality) {
  return quality === 'medium' || quality === 'high';
}

export function createDetailBudget(load, abort) {
  let active = false, job, calmSince = null, next = 0, upload = false, abortedJob;
  function suspend() {
    calmSince = null;
    upload = false;
    if (job && abortedJob !== job) { abortedJob = job; abort(); }
  }
  return {
    start() { active = true; calmSince = null; upload = false; next = 0; },
    suspend,
    stop() { active = false; suspend(); },
    mayUpload: () => upload,
    tick(time, point, velocity, frameMs, eligible) {
      if (!active) return;
      if (!eligible) { suspend(); return; }
      if (frameMs > 42 || velocity.x ** 2 + (velocity.z ?? velocity.y) ** 2 > 3.25 ** 2) {
        calmSince = null;
        upload = false;
        return;
      }
      calmSince ??= time;
      upload = time - calmSince >= 180;
      if (!upload || job || time < next) return;
      next = time + 320;
      job = Promise.resolve(load(point, velocity)).catch(console.warn).finally(() => { job = abortedJob = null; });
      return job;
    },
  };
}

// Start with weak desktop Chromium clients, tested independently. Explicit
// ?mapStream=1 remains a preview on other engines; ?mapStream=0 is a rollback.
export function roomStreamMode({rc07, capable, requested, quality, userAgent = ''}) {
  if (!rc07 || !capable || requested === '0') return 'full';
  if (requested === '1') return 'explicit';
  if (!['low','adaptive','potato'].includes(quality)) return 'full';
  if (!/Chrome\/\d+/.test(userAgent) || /Mobile|Android|CriOS|FxiOS/.test(userAgent)) return 'full';
  return 'automatic';
}

export function canRetryFullMap(mode, signal, published, contextLost) {
  return mode === 'automatic' && !signal.aborted && !published && !contextLost;
}
