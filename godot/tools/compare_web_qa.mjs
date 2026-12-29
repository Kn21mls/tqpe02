// Compare recorded smoke_web.mjs runs. No game launch or external I/O.
// node godot/tools/compare_web_qa.mjs before/report.json fixed/report.json [default/report.json]
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const [beforePath, fixedPath, defaultPath] = process.argv.slice(2);
assert.ok(beforePath && fixedPath, 'Need before and fixed-quality report.json paths');
const read = async path => JSON.parse(await readFile(path,'utf8'));
const before = await read(beforePath);
const fixed = await read(fixedPath);
const adaptive = defaultPath ? await read(defaultPath) : null;
for (const report of [before,fixed,adaptive].filter(Boolean)) {
  assert.deepEqual(report.errors,[], 'Only clean smoke results are comparable');
  assert.ok(report.locked && report.resumed && report.returned && report.frameChanged, 'Expected complete Free Play smoke');
  assert.deepEqual(report.perf.drawingBuffer,[1280,720], 'Mismatched player canvas');
  assert.equal(report.perf.webglRenderer,before.perf.webglRenderer,'Different browser renderer');
}
assert.ok(Number(fixed.phases.firstReady.renderScale)===1, 'Fixed-quality candidate did not report 100% 3D scale');
function sample(report) {
  const {perf, phases, chromiumProcesses} = report;
  return {
    menuMs:report.bootMs,
    freeAfterPlayMs:report.freeMs,
    bootToReadyMs:report.bootMs + report.freeMs, // excludes screenshot/UI action time
    sameTabReentryMs:report.warmMs ?? null,
    menuWireBytes:phases.menu.totalWire,
    readyWireBytes:phases.firstReady.totalWire,
    afterPlayWireBytes:phases.firstReady.totalWire-phases.menu.totalWire,
    first3dScale:phases.firstReady.renderScale==null ? null : Number(phases.firstReady.renderScale),
    walkFrames:perf.frames,
    walkFpsShortSmoke:perf.fps,
    p95Reliable:perf.frames>=perf.minFramesForPercentiles ? perf.p95 : null,
    sampledPeakRssBytes:chromiumProcesses?.sampleCount ? chromiumProcesses.peakRssBytes : null,
    sampledWalkCpuSeconds:chromiumProcesses?.sampleCount ? chromiumProcesses.walkCpuSeconds : null,
    causeOfFPSLimit:perf.webglRenderer.includes('SwiftShader') ? 'software rendering; not hardware FPS' : 'not established',
  };
}
const a=sample(before), b=sample(fixed);
const pct = (x,y) => Math.round(((y-x)/x)*1000)/10;
console.log(JSON.stringify({before:a,fixed:b, adaptive:adaptive ? sample(adaptive) : null,
  percentChangedFixed:{menuWire:pct(a.menuWireBytes,b.menuWireBytes),readyWire:pct(a.readyWireBytes,b.readyWireBytes),
    menuMs:pct(a.menuMs,b.menuMs),freeAfterPlayMs:pct(a.freeAfterPlayMs,b.freeAfterPlayMs)},
  caveats:['Single-run timings; report split and total separately.',
    'Frame measurements are short synthetic input smoke; not hardware qualification.',
    'RSS is summed Chromium descendants and may count shared mappings more than once.',
    'Do not compare fixed 100% to adaptive FPS as like-for-like.']},null,2));
