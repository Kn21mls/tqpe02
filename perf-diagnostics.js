import {gpuTimer, sampleWindow} from './perf-metrics.js';

export function createPerfDiagnostics() {
  const metrics = Object.fromEntries([
    'rafMs', 'renderIntervalMs', 'cpuUpdateMs', 'cpuRenderSubmitMs', 'sandboxUpdateMs',
    'gpuRenderMs', 'drawCalls', 'triangles',
  ].map(key => [key, sampleWindow()]));
  let previousFrame, previousRender, callbackStart, renderStart, sessionStart, firstSubmitAt, textAt = 0;
  let cpuRecorded = false;
  let stageStart, stageName, startAt, loaded, mode = null, renderedFrames = 0;
  let gpu, glLost = false;
  const phases = {};
  let details = () => ({});
  let qualityLabel = () => '';
  const panel = document.createElement('aside');
  const readout = document.createElement('pre');
  const download = document.createElement('button');
  const reset = document.createElement('button');
  panel.setAttribute('aria-label', 'Performance diagnostics');
  panel.style.cssText = 'position:fixed;top:12px;right:12px;z-index:10000;background:#101511ec;color:#d7efce;text-align:left;padding:8px;border:1px solid #547052;border-radius:6px;font:12px/1.4 monospace;max-width:calc(100vw - 24px);';
  readout.style.cssText = 'margin:0 0 5px;white-space:pre-wrap';
  readout.textContent = 'NIS perf: waiting for school';
  download.textContent = 'Download JSON';
  reset.textContent = 'Reset frames';
  panel.append(readout, download, reset);
  document.body.append(panel);
  const isMeasuring = () => !document.hidden;
  const clearIntervals = () => { previousFrame = previousRender = undefined; };
  function resetFrames() {
    for (const window of Object.values(metrics)) window.clear();
    clearIntervals();
    gpu?.clear();
    renderedFrames = 0;
    sessionStart = performance.now();
  }
  document.addEventListener('visibilitychange', clearIntervals);
  reset.onclick = resetFrames;
  let adaptiveGpu = false;
  const snapshot = () => {
    const measurements = Object.fromEntries(Object.entries(metrics).map(([name, window]) => [name, window.summary()]));
    const rate = metric => metric?.mean > 0 ? 1000 / metric.mean : null;
    const memory = performance.memory;
    const nav = performance.getEntriesByType('navigation')[0];
    const interestingResource = entry => {
      const path = new URL(entry.name).pathname;
      return /\.(?:gltf|glb|wasm|ktx2|webp|png|jpe?g|js|json)$/i.test(path);
    };
    return {
      version: 1, mode, clock: new Date().toISOString(), elapsedMs: performance.now() - (sessionStart ?? performance.now()),
      renderedFrames, rafFps: rate(measurements.rafMs), renderedFrameRate: rate(measurements.renderIntervalMs),
      ...measurements, gpuTimerAvailable: Boolean(gpu) && !glLost,
      load: loaded ?? null, navigation: nav ? {domContentLoadedMs: nav.domContentLoadedEventEnd} : null,
      resourceTiming: performance.getEntriesByType('resource').filter(interestingResource).slice(-120).map(entry => ({
        path: new URL(entry.name).pathname, ms: entry.duration, transferBytes: entry.transferSize,
        encodedBytes: entry.encodedBodySize, decodedBytes: entry.decodedBodySize,
      })),
      memory: memory ? {usedJSHeapBytes: memory.usedJSHeapSize, totalJSHeapBytes: memory.totalJSHeapSize} : null,
      browser: navigator.userAgent, viewport: {width: innerWidth, height: innerHeight, devicePixelRatio},
      ...details(),
    };
  };
  download.onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot(), null, 2)], {type: 'application/json'}));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nis-performance.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const text = (n, digits = 1) => Number.isFinite(n) ? n.toFixed(digits) : '—';
  function updateReadout(now) {
    if (now < textAt) return;
    textAt = now + 1000;
    // Only a few rolling summaries are needed for the HUD; full JSON is on demand.
    const raf = metrics.rafMs.summary(), render = metrics.renderIntervalMs.summary();

    readout.textContent = [
      `${qualityLabel()}  rAF ${text(1000 / raf?.mean)} | rendered ${text(1000 / render?.mean)} FPS`,
      `rAF p95 ${text(raf?.p95)} ms · >50 ms: ${raf?.over50 ?? 0}`,
      `CPU submit p95 ${text(metrics.cpuRenderSubmitMs.summary()?.p95)} · GPU ${text(metrics.gpuRenderMs.summary()?.p95)} ms`,
      `draws p95 ${text(metrics.drawCalls.summary()?.p95, 0)} · tris ${text(metrics.triangles.summary()?.p95, 0)}`,
    ].join('\n');
  }
  return {
    useAdaptiveTimer(enabled) {
      if (adaptiveGpu === enabled) return;
      gpu?.clear();
      adaptiveGpu = enabled;
    },
    adaptiveGpuSample(ms) { if (adaptiveGpu && !glLost) metrics.gpuRenderMs.push(ms); },
    setDetails(fn, label) { details = fn; qualityLabel = label; },
    attach(renderer) {
      const canvas = renderer.domElement;
      gpu = gpuTimer(renderer.getContext(), value => metrics.gpuRenderMs.push(value));
      canvas.addEventListener('webglcontextlost', () => { gpu = null; glLost = true; });
      canvas.addEventListener('webglcontextrestored', () => {
        gpu = gpuTimer(renderer.getContext(), value => metrics.gpuRenderMs.push(value));
        glLost = false;
      });
    },
    beginLoad() {
      startAt = stageStart = performance.now();
      stageName = 'prepare';
      for (const key of Object.keys(phases)) delete phases[key];
    },
    stage(name) {
      if (startAt === undefined || name === stageName) return;
      const now = performance.now();
      phases[stageName] = (phases[stageName] ?? 0) + now - stageStart;
      stageName = name;
      stageStart = now;
    },
    ready(gameMode) {
      this.stage('gameplay');
      loaded = {firstRenderSubmittedMs: startAt === undefined ? null : performance.now() - startAt, stagesMs: {...phases}};
      startAt = undefined;
      mode = gameMode;
      resetFrames();
      firstSubmitAt = performance.now();
    },
    beginFrame(time, paused) {
      if (!isMeasuring() || paused) {
        clearIntervals();
        callbackStart = undefined;
        return;
      }
      callbackStart = performance.now();
      cpuRecorded = false;
      if (firstSubmitAt !== undefined) {
        loaded.firstSubmitToNextCallbackMs = callbackStart - firstSubmitAt;
        firstSubmitAt = undefined;
      }
      if (previousFrame !== undefined) metrics.rafMs.push(time - previousFrame);
      previousFrame = time;
    },
    sandbox(ms) { if (callbackStart !== undefined) metrics.sandboxUpdateMs.push(ms); },
    beforeRender(renderer, time) {
      if (callbackStart === undefined || glLost) return false;
      metrics.cpuUpdateMs.push(performance.now() - callbackStart);
      cpuRecorded = true;
      if (previousRender !== undefined) metrics.renderIntervalMs.push(time - previousRender);
      previousRender = time;
      renderedFrames++;
      if (!adaptiveGpu) {
        gpu?.poll();
        if (renderedFrames % 12 === 1) gpu?.begin();
      }
      renderer.info.autoReset = false;
      renderer.info.reset();
      renderStart = performance.now();
      return true;
    },
    afterRender(renderer) {
      const info = renderer.info;
      info.autoReset = true;
      if (!adaptiveGpu) gpu?.end();
      metrics.cpuRenderSubmitMs.push(performance.now() - renderStart);
      metrics.drawCalls.push(info.render.calls);
      metrics.triangles.push(info.render.triangles);
    },
    endFrame() {
      const now = performance.now();
      if (callbackStart !== undefined && !cpuRecorded) metrics.cpuUpdateMs.push(now - callbackStart);
      updateReadout(now);
    },
    clearIntervals,
  };
}
