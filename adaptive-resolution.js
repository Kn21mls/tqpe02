const scales = [.45, .55, .65, .75, .85];
const initial = 2, windowSize = 24;
const cooldownMs = 1500;

// GPU cost decides whether to lower quality; slow callbacks can only veto a raise.
export function createScaleController() {
  let index = initial, lastChange = -Infinity, fastWindows = 0;
  const samples = [];
  return {
    get scale() { return scales[index]; },
    clear() { samples.length = fastWindows = 0; },
    sample(gpuMs, rafMs, now) {
      if (!Number.isFinite(gpuMs) || gpuMs <= 0 || now - lastChange < cooldownMs) return false;
      samples.push({gpuMs, rafMs});
      if (samples.length < windowSize) return false;
      const cost = samples.map(x => x.gpuMs).sort((a, b) => a - b)[Math.ceil(windowSize * .8) - 1];
      const enoughHeadroom = cost < 9 && samples.filter(x => x.rafMs <= 27).length >= 20;
      fastWindows = enoughHeadroom ? fastWindows + 1 : 0;
      samples.length = 0;
      const next = Math.max(0, Math.min(scales.length - 1, index + (cost > 17 ? -1 : fastWindows >= 2 ? 1 : 0)));
      if (index === next) return false;
      index = next;
      lastChange = now;
      fastWindows = 0;
      return true;
    },
  };
}

// No GPU timer: cadence is a heuristic, not a measurement of GPU time.
// Try a smaller buffer only after sustained misses with enough measured CPU
// headroom. Keep it only when frame intervals improve on the subsequent sample.
export function createCadenceFallback() {
  const window = 32, settle = 8, cooldown = 8000;
  const samples = [];
  let current = initial, trial = null, slow = 0, fast = 0, allowedAt = 0;
  const percentile = (key, p) => samples.map(row => row[key]).sort((a, b) => a - b)[Math.ceil(window * p) - 1];
  function invalidate() {
    samples.length = slow = fast = 0;
    if (trial) current = trial.from;
    trial = null;
  }
  return {
    get scale() { return scales[current]; },
    get probing() { return Boolean(trial); },
    clear: invalidate,
    sample(frameMs, cpuMs, now) {
      if (!Number.isFinite(frameMs) || !Number.isFinite(cpuMs) || frameMs < 4 || frameMs > 140 || cpuMs < 0) {
        invalidate();
        return;
      }
      if (!trial && now < allowedAt) return;
      if (trial && trial.skip > 0) { trial.skip--; return; }
      samples.push({frameMs, cpuMs});
      if (samples.length < window) return;
      const cadence = percentile('frameMs', .8), cpu = percentile('cpuMs', .8);
      samples.length = 0;
      if (trial) {
        const improved = trial.direction < 0
          ? cadence <= trial.cadence - Math.max(2, trial.cadence * .12)
          : cadence <= Math.min(20.5, trial.cadence + 2) && cpu <= 12;
        if (!improved) current = trial.from;
        trial = null;
        allowedAt = now + cooldown;
        return;
      }
      slow = cadence >= 24 && cpu <= 12 ? slow + 1 : 0;
      fast = cadence <= 18.5 && cpu <= 10 ? fast + 1 : 0;
      const direction = slow >= 2 && current > 0 ? -1 : fast >= 4 && current < initial ? 1 : 0;
      if (!direction) return;
      trial = {from: current, direction, cadence, skip: settle};
      current += direction;
      slow = fast = 0;
      allowedAt = now + cooldown;
    },
  };
}

export function createAdaptiveResolution(gl, onSample) {
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const controller = createScaleController(), fallback = timer ? null : createCadenceFallback(), pending = [];
  let active, nextSample = 0;
  function clearPending() {
    for (const entry of pending.splice(0)) gl.deleteQuery(entry.query);
  }
  return {
    get scale() { return fallback?.scale ?? controller.scale; },
    get policy() { return fallback ? 'cadence' : 'gpu-timer'; },
    get probing() { return fallback?.probing ?? false; },
    get available() { return Boolean(timer) && !gl.isContextLost(); },
    begin(rafMs, now, previousCpuMs) {
      if (gl.isContextLost()) return;
      if (!timer) { fallback.sample(rafMs, previousCpuMs, now); return; }
      if (gl.getParameter(timer.GPU_DISJOINT_EXT)) {
        clearPending();
        controller.clear();
        return;
      }
      const entry = pending[0];
      if (entry && gl.getQueryParameter(entry.query, gl.QUERY_RESULT_AVAILABLE)) {
        pending.shift();
        const gpuMs = gl.getQueryParameter(entry.query, gl.QUERY_RESULT) / 1e6;
        gl.deleteQuery(entry.query);
        onSample?.(gpuMs);
        if (controller.sample(gpuMs, entry.rafMs, now)) clearPending();
      }
      if (now < nextSample || pending.length >= 3 || gl.getQuery(timer.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) return;
      const query = gl.createQuery();
      if (!query) return;
      active = {query, rafMs};
      nextSample = now + 32;
      gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
    },
    end() {
      if (!active) return;
      if (!gl.isContextLost()) {
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        pending.push(active);
      }
      active = null;
    },
    clear() {
      if (active) this.end();
      clearPending();
      controller.clear();
      fallback?.clear();
    },
  };
}
