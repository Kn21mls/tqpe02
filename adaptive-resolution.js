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

export function createAdaptiveResolution(gl, onSample) {
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const controller = createScaleController(), pending = [];
  let active, nextSample = 0;
  function clearPending() {
    for (const entry of pending.splice(0)) gl.deleteQuery(entry.query);
  }
  return {
    get scale() { return controller.scale; },
    get available() { return Boolean(timer) && !gl.isContextLost(); },
    begin(rafMs, now) {
      if (!timer || gl.isContextLost()) return;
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
    },
  };
}
