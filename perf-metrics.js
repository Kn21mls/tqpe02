// Bounded storage. Sorting/percentiles happen only when taking a snapshot.
export function sampleWindow(capacity = 7200) {
  const values = new Float64Array(capacity);
  let next = 0, length = 0;
  return {
    push(value) {
      if (!Number.isFinite(value) || value < 0) return;
      values[next] = value;
      next = (next + 1) % values.length;
      length = Math.min(length + 1, values.length);
    },
    clear() { next = length = 0; },
    summary() {
      if (!length) return null;
      const sorted = values.slice(0, length).sort();
      let sum = 0, over33 = 0, over50 = 0, over100 = 0;
      for (const value of sorted) {
        sum += value;
        if (value > 33.34) over33++;
        if (value > 50) over50++;
        if (value > 100) over100++;
      }
      const at = q => sorted[Math.ceil(q * length) - 1];
      return {n: length, mean: sum / length, p50: at(.50), p95: at(.95), p99: at(.99),
        max: sorted[length - 1], over33, over50, over100};
    },
  };
}

export function gpuTimer(gl, onSample) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext) return null;
  let active = null;
  const pending = [];
  return {
    poll() {
      if (!pending.length) return;
      if (gl.getParameter(ext.GPU_DISJOINT_EXT)) {
        for (const query of pending.splice(0)) gl.deleteQuery(query);
        return;
      }
      const query = pending[0];
      if (!query || !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return;
      pending.shift();
      onSample(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(query);
    },
    begin() {
      if (active || pending.length >= 3) return;
      active = gl.createQuery();
      if (active) gl.beginQuery(ext.TIME_ELAPSED_EXT, active);
    },
    end() {
      if (!active) return;
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      pending.push(active);
      active = null;
    },
    clear() {
      for (const query of pending.splice(0)) gl.deleteQuery(query);
    },
  };
}

// Bounded, rare evidence; counters and slowest events survive truncation.
export function stallJournal(capacity = 24) {
  const recent = [], counts = {}, worst = {};
  return {
    add(event) {
      counts[event.kind] = (counts[event.kind] ?? 0) + 1;
      if (!worst[event.kind] || worst[event.kind].ms < event.ms) worst[event.kind] = event;
      if (recent.length === capacity) recent.shift();
      recent.push(event);
    },
    clear() {
      recent.length = 0;
      for (const name of Object.keys(counts)) delete counts[name];
      for (const name of Object.keys(worst)) delete worst[name];
    },
    snapshot() { return {counts: {...counts}, worst: {...worst}, recent: [...recent]}; },
  };
}

// The rAF timestamp is the browser's frame clock, not the JS entry time.
// Compare JS entry/exit on one monotonic clock; never label the time between
// callbacks as GPU, GC, shader work or even main-thread work without evidence.
export function callbackBreakdown(start, end, nextStart) {
  if (![start, end, nextStart].every(Number.isFinite) || end < start || nextStart < end) return null;
  const ms = value => Math.round(value * 1000) / 1000;
  return {
    previousCallbackStartedAtMs: ms(start),
    previousCallbackMs: ms(end - start),
    betweenCallbacksMs: ms(nextStart - end),
    callbackIntervalMs: ms(nextStart - start),
  };
}

export function observeLongTasks(Observer = globalThis.PerformanceObserver, capacity = 24) {
  if (!Observer?.supportedEntryTypes?.includes('longtask')) return null;
  const entries = [];
  const record = records => {
    for (const {startTime, duration} of records) {
      if (entries.length === capacity) entries.shift();
      entries.push({startMs: startTime, durationMs: duration});
    }
  };
  try {
    const observer = new Observer(list => record(list.getEntries()));
    observer.observe({type: 'longtask'});
    return {
      // Read queued entries even if the observer callback hasn't fired yet.
      snapshot(windows) {
        record(observer.takeRecords());
        return entries.filter(task => windows.some(([from, until]) =>
          task.startMs < until && task.startMs + task.durationMs > from));
      },
    };
  } catch {
    return null;
  }
}
