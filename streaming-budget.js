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
