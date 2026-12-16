import {callbackBreakdown, gpuTimer, observeLongTasks, sampleWindow, stallJournal} from './perf-metrics.js';
import {perfRouteCoverage, perfRouteId} from './perf-route.js';
import {createStartupTrace} from './perf-startup.js';
import {performanceResourceType, sharePerformanceSnapshot} from './perf-share.js';

const build = typeof NIS_BUILD_IDENTITY === 'undefined' ? null : NIS_BUILD_IDENTITY;

export function createPerfDiagnostics() {
  const metrics = Object.fromEntries([
    'rafMs', 'renderIntervalMs', 'cpuUpdateMs', 'cpuRenderSubmitMs', 'sandboxUpdateMs',
    'gpuRenderMs', 'drawCalls', 'triangles', 'cpuRenderPrepareMs', 'cpuRenderSceneMs', 'cpuRenderCompositeMs',
  ].map(key => [key, sampleWindow()]));
  let previousFrame, previousRender, callbackStart, renderStart, sessionStart, routeFinishedAt, textAt = 0;
  let cpuRecorded = false, activeSampleMs = 0, lastRafGap, lastPhysics, currentUpdate, programsBefore, lastSubmission;
  let currentView, lastPasses, priorCallbackStart, priorCallbackEnd, priorHadSubmission, hudMs;
  let sessionGraphics, settingsChanged = false, routeStatus = null, routeAction;
  const stalls = stallJournal(), routeViews = new Map(), startup = createStartupTrace();
  const previousStats = {};
  let stageStart, stageName, startAt, firstRenderAt, firstSubmittedAt, parallelCompile = null;
  let loaded, mode = null, renderedFrames = 0;
  let gpu, glLost = false;
  const phases = {};
  let details = () => ({});
  let qualityLabel = () => '';
  let pose = () => null;
  let graphics = () => null;
  const panel = document.createElement('aside');
  const readout = document.createElement('pre');
  const download = document.createElement('button');
  const reset = document.createElement('button');
  panel.setAttribute('aria-label', 'Performance diagnostics');
  panel.style.cssText = 'position:fixed;top:12px;right:12px;z-index:10000;background:#101511ec;color:#d7efce;text-align:left;padding:8px;border:1px solid #547052;border-radius:6px;font:12px/1.4 monospace;max-width:calc(100vw - 24px);';
  readout.style.cssText = 'margin:0 0 5px;white-space:pre-wrap';
  readout.textContent = 'NIS perf: waiting for school';
  download.textContent = 'Shareable JSON';
  const downloadLocal = document.createElement('button');
  downloadLocal.textContent = 'Download JSON';
  downloadLocal.title = 'Private detailed export; includes position and device details';
  reset.textContent = 'Reset frames';
  const routeButton = document.createElement('button');
  routeButton.textContent = 'Run 24s camera route';
  routeButton.hidden = true;
  routeButton.onclick = () => routeAction?.();
  panel.append(readout, download, downloadLocal, reset, routeButton);
  document.body.append(panel);
  const clearIntervals = () => {
    previousFrame = previousRender = lastSubmission = priorCallbackStart = priorCallbackEnd = undefined;
  };
  const longTasks = observeLongTasks();
  const round = ms => Math.round(ms * 1000) / 1000;
  function resetFrames() {
    for (const window of Object.values(metrics)) window.clear();
    clearIntervals();
    gpu?.clear();
    renderedFrames = 0;
    activeSampleMs = 0;
    currentView = undefined;
    routeViews.clear();
    sessionGraphics = undefined;
    settingsChanged = false;
    stalls.clear();
    sessionStart = performance.now();
    routeFinishedAt = undefined;
  }
  document.addEventListener('visibilitychange', () => {
    clearIntervals();
    startup.visibilityChanged(document.hidden);
  });
  reset.onclick = () => { if (routeStatus?.status !== 'running') { routeStatus = null; resetFrames(); } };
  let adaptiveGpu = false;
  const snapshot = () => {
    const measurements = Object.fromEntries(Object.entries(metrics).map(([name, window]) => [name, window.summary()]));
    const rate = metric => metric?.mean > 0 ? 1000 / metric.mean : null;
    const memory = performance.memory;
    const nav = performance.getEntriesByType('navigation')[0];
    const firstRender = startup.snapshot();
    const interestingResource = entry => {
      const path = new URL(entry.name).pathname;
      return performanceResourceType(path) !== 'other';
    };
    const now = performance.now(), windows = [];
    if (loaded?.startedAtMs !== undefined) windows.push([loaded.startedAtMs, loaded.readyAtMs]);
    if (sessionStart !== undefined) windows.push([sessionStart, routeFinishedAt ?? now]);
    return {
      version: 3, build, mode, clock: new Date().toISOString(), elapsedMs: performance.now() - (sessionStart ?? performance.now()),
      activeSampleMs: round(activeSampleMs),
      cameraRoute: routeStatus && {...routeStatus, ...perfRouteCoverage(routeViews.keys()), views: Object.fromEntries([...routeViews].map(([id, row]) => [id, {
        draws: row.draws.summary(), triangles: row.tris.summary(), cpuSubmitMs: row.submit.summary(),
        cpuRenderPrepareMs: row.prepare.summary(), cpuRenderSceneMs: row.scene.summary(),
        cpuRenderCompositeMs: row.composite.summary(),
      }]))}, player: pose(),
      graphics: {start: sessionGraphics ?? null, end: graphics(), changed: settingsChanged},
      stalls: stalls.snapshot(),
      longTasks: longTasks ? {available: true, entries: longTasks.snapshot(windows)} : {available: false},
      renderedFrames, rafFps: rate(measurements.rafMs), renderedFrameRate: rate(measurements.renderIntervalMs),
      ...measurements, gpuTimerAvailable: Boolean(gpu) && !glLost,
      load: loaded ? {...loaded, firstRender,
        firstSubmitToNextCallbackMs: firstRender?.firstActiveCallbackMs ?? null} : null,
      navigation: nav ? {domContentLoadedMs: nav.domContentLoadedEventEnd} : null,
      resourceTiming: performance.getEntriesByType('resource').filter(interestingResource).slice(-120).map(entry => ({
        path: new URL(entry.name).pathname, ms: entry.duration, transferBytes: entry.transferSize,
        encodedBytes: entry.encodedBodySize, decodedBytes: entry.decodedBodySize,
      })),
      memory: memory ? {usedJSHeapBytes: memory.usedJSHeapSize, totalJSHeapBytes: memory.totalJSHeapSize} : null,
      browser: navigator.userAgent, viewport: {width: innerWidth, height: innerHeight, devicePixelRatio},
      ...details(),
    };
  };
  function downloadReport(isPrivate) {
    const sample = snapshot();
    const report = isPrivate ? sample : sharePerformanceSnapshot(sample);
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], {type: 'application/json'}));
    const a = document.createElement('a');
    a.href = url;
    a.download = `nis-performance-${build?.sha?.slice(0, 8) ?? 'unknown'}${isPrivate ? '-private' : ''}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  download.onclick = () => downloadReport(false);
  downloadLocal.onclick = () => downloadReport(true);
  const text = (n, digits = 1) => Number.isFinite(n) ? n.toFixed(digits) : '—';
  function updateReadout(now) {
    if (now < textAt) return;
    textAt = now + 1000;
    // Only a few rolling summaries are needed for the HUD; full JSON is on demand.
    const raf = metrics.rafMs.summary(), render = metrics.renderIntervalMs.summary();

    const routeCoverage = routeStatus?.status === 'finished' ? perfRouteCoverage(routeViews.keys()) : null;
    readout.textContent = [
      `${qualityLabel()}  rAF ${text(1000 / raf?.mean)} | rendered ${text(1000 / render?.mean)} FPS`,
      `rAF p95 ${text(raf?.p95)} ms · >50 ms: ${raf?.over50 ?? 0}`,
      `CPU submit p95 ${text(metrics.cpuRenderSubmitMs.summary()?.p95)} · GPU ${text(metrics.gpuRenderMs.summary()?.p95)} ms`,
      `draws p95 ${text(metrics.drawCalls.summary()?.p95, 0)} · tris ${text(metrics.triangles.summary()?.p95, 0)}`,
      ...(routeStatus ? [`Camera route: ${routeStatus.status}${routeCoverage?.completeCoverage === false ? ' (missing views)' : ''}`] : []),
    ].join('\n');
  }
  return {
    useAdaptiveTimer(enabled) {
      if (adaptiveGpu === enabled) return;
      gpu?.clear();
      adaptiveGpu = enabled;
    },
    adaptiveGpuSample(ms) { if (adaptiveGpu && !glLost) metrics.gpuRenderMs.push(ms); },
    setDetails(fn, label, graphicsState, playerPose) {
      details = fn; qualityLabel = label; graphics = graphicsState; pose = playerPose;
    },
    graphicsChanged() { if (sessionGraphics) settingsChanged = true; },
    setupRoute(action, available) { routeAction = action; routeButton.hidden = !available; },
    startRoute() { resetFrames(); routeStatus = {id: perfRouteId, status: 'running'}; },
    endRoute(status) {
      routeStatus = {id: perfRouteId, status};
      routeFinishedAt = performance.now();
      clearIntervals();
    },
    attach(renderer) {
      const canvas = renderer.domElement;
      const shaderSupport = () => { parallelCompile = renderer.extensions.has('KHR_parallel_shader_compile'); };
      shaderSupport();
      gpu = gpuTimer(renderer.getContext(), value => metrics.gpuRenderMs.push(value));
      canvas.addEventListener('webglcontextlost', () => { gpu = null; glLost = true; });
      canvas.addEventListener('webglcontextrestored', () => {
        shaderSupport();
        gpu = gpuTimer(renderer.getContext(), value => metrics.gpuRenderMs.push(value));
        glLost = false;
      });
    },
    beginLoad() {
      startup.reset();
      loaded = firstRenderAt = firstSubmittedAt = undefined;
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
    beginInitialRender(renderer) {
      firstRenderAt = performance.now();
      startup.begin(firstRenderAt, document.hidden, renderer.info.programs?.length ?? null);
    },
    endInitialRender(renderer) {
      firstSubmittedAt = performance.now();
      startup.end(firstSubmittedAt, renderer.info.programs?.length ?? null);
    },
    ready(gameMode) {
      this.stage('gameplay');
      const readyAt = performance.now();
      loaded = {
        // Keep the legacy field stable; it stopped after initial render and
        // the remaining synchronous entry setup. New fields name both edges.
        firstRenderSubmittedMs: startAt === undefined ? null : round(readyAt - startAt),
        initialSubmitStartMs: startAt === undefined || firstRenderAt === undefined ? null : round(firstRenderAt - startAt),
        initialSubmitEndMs: startAt === undefined || firstSubmittedAt === undefined ? null : round(firstSubmittedAt - startAt),
        startedAtMs: startAt === undefined ? undefined : round(startAt),
        readyAtMs: round(readyAt),
        parallelCompileExtension: parallelCompile,
        stagesMs: {...phases},
      };
      startAt = undefined;
      mode = gameMode;
      routeStatus = null;
      resetFrames();
    },
    beginFrame(time, paused, startedAt) {
      const hidden = document.hidden;
      if (hidden || paused || ['finished', 'interrupted'].includes(routeStatus?.status)) {
        if (startup.waiting) startup.callback(performance.now(), {hidden, paused});
        clearIntervals();
        callbackStart = undefined;
        return;
      }
      callbackStart = startedAt;
      cpuRecorded = false;
      lastPhysics = null;
      currentView = undefined;
      if (sessionGraphics === undefined) sessionGraphics = graphics();
      if (startup.waiting) startup.callback(callbackStart, {hidden, paused});
      lastRafGap = previousFrame === undefined ? null : time - previousFrame;
      if (lastRafGap !== null) {
        metrics.rafMs.push(lastRafGap);
        activeSampleMs += lastRafGap;
        if (lastRafGap > 50) {
          stalls.add({kind: 'raf-gap', ms: round(lastRafGap), frame: renderedFrames + 1,
            activeMs: round(activeSampleMs), player: pose(), observedAtMs: round(callbackStart),
            callback: callbackBreakdown(priorCallbackStart, priorCallbackEnd, callbackStart),
            previousCallbackHudMs: hudMs ?? null, previousCallbackHadSubmission: Boolean(priorHadSubmission),
            previousSubmission: lastSubmission ? {...lastSubmission, buffer: [lastSubmission.width, lastSubmission.height]} : null});
        }
      }
      previousFrame = time;
    },
    sandbox(ms) {
      if (callbackStart === undefined) return;
      metrics.sandboxUpdateMs.push(ms);
      lastPhysics = ms;
    },
    renderPasses(row) {
      startup.passes(row);
      if (callbackStart !== undefined) lastPasses = row;
    },
    beforeRender(renderer, time, view) {
      if (callbackStart === undefined || glLost) return false;
      const updateMs = performance.now() - callbackStart;
      metrics.cpuUpdateMs.push(updateMs);
      cpuRecorded = true;
      if (previousRender !== undefined) metrics.renderIntervalMs.push(time - previousRender);
      previousRender = time;
      renderedFrames++;
      currentUpdate = updateMs;
      programsBefore = renderer.info.programs?.length ?? null;
      currentView = view;
      lastPasses = null;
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
      const submitMs = performance.now() - renderStart;
      if (!adaptiveGpu) gpu?.end();
      metrics.cpuRenderSubmitMs.push(submitMs);
      if (lastPasses) {
        metrics.cpuRenderPrepareMs.push(lastPasses.prepareMs);
        metrics.cpuRenderSceneMs.push(lastPasses.sceneMs);
        metrics.cpuRenderCompositeMs.push(lastPasses.compositeMs);
      }
      metrics.drawCalls.push(info.render.calls);
      metrics.triangles.push(info.render.triangles);
      if (currentView) {
        if (!routeViews.has(currentView)) routeViews.set(currentView, Object.fromEntries(
          ['draws', 'tris', 'submit', 'prepare', 'scene', 'composite'].map(key => [key, sampleWindow(1200)])));
        const row = routeViews.get(currentView);
        row.draws.push(info.render.calls); row.tris.push(info.render.triangles); row.submit.push(submitMs);
        if (lastPasses) {
          row.prepare.push(lastPasses.prepareMs); row.scene.push(lastPasses.sceneMs); row.composite.push(lastPasses.compositeMs);
        }
      }
      const row = previousStats;
      row.frame = renderedFrames; row.cpuSubmitMs = round(submitMs); row.updateMs = round(currentUpdate);
      row.sandboxMs = lastPhysics === null ? null : round(lastPhysics);
      row.draws = info.render.calls; row.tris = info.render.triangles; row.cpuPasses = lastPasses;
      row.programsBefore = programsBefore; row.programsAfter = info.programs?.length ?? null;
      row.width = renderer.domElement.width; row.height = renderer.domElement.height;
      lastSubmission = row;
      if (submitMs > 50) stalls.add({kind: 'render-submit', ms: round(submitMs), activeMs: round(activeSampleMs),
        player: pose(), observedAtMs: round(renderStart), rafFrameGapMs: lastRafGap === null ? null : round(lastRafGap), ...lastSubmission});
    },
    endFrame() {
      const now = performance.now();
      if (callbackStart !== undefined && !cpuRecorded) metrics.cpuUpdateMs.push(now - callbackStart);
      const readoutDue = now >= textAt;
      updateReadout(now);
      if (callbackStart !== undefined) {
        priorCallbackStart = callbackStart;
        priorCallbackEnd = performance.now();
        priorHadSubmission = cpuRecorded;
        hudMs = readoutDue ? round(priorCallbackEnd - now) : 0;
      }
    },
    clearIntervals,
  };
}
