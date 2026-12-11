import assert from 'node:assert/strict';
import test from 'node:test';
import {createStartupTrace} from '../perf-startup.js';
import {comparePotatoOutput, resolvePotatoOutput} from '../perf-output-probe.js';

test('startup splits a real paused callback at 4 ms from a first active callback 10 s later', () => {
  const trace = createStartupTrace();
  trace.begin(100, false, 2);
  trace.passes({prepareMs: .4, sceneMs: 12, compositeMs: 0});
  trace.end(113.2, 23);
  trace.callback(117.2, {paused: true, hidden: false});
  trace.visibilityChanged(true);
  trace.visibilityChanged(false);
  trace.callback(10355.2, {paused: false, hidden: false});
  trace.callback(10366, {paused: false, hidden: false});
  assert.deepEqual(trace.snapshot(), {
    cpuSubmitMs: 13.2,
    cpuPasses: {prepareMs: .4, sceneMs: 12, compositeMs: 0},
    programsBefore: 2, programsAfter: 23,
    firstCallback: {delayMs: 4, paused: true, hidden: false},
    firstActiveCallbackMs: 10242,
    sawHiddenBeforeActive: true,
  });
});

test('startup does not invent a browser callback or carry old data over to a new game', () => {
  const trace = createStartupTrace();
  assert.equal(trace.snapshot(), null);
  trace.begin(10, true);
  trace.callback(11, {hidden: true, paused: true}); // no submitted frame yet
  trace.end(12);
  assert.equal(trace.snapshot().firstCallback, null);
  assert.equal(trace.snapshot().firstActiveCallbackMs, null);
  trace.callback(15, {paused: false, hidden: true});
  assert.equal(trace.snapshot().firstCallback.hidden, true);
  assert.equal(trace.waiting, true);
  trace.reset();
  assert.equal(trace.snapshot(), null);
  assert.equal(trace.waiting, false);
  trace.begin(20, false);
  trace.end(22);
  trace.callback(26, {paused: false, hidden: false});
  assert.equal(trace.snapshot().sawHiddenBeforeActive, false);
  assert.equal(trace.snapshot().firstActiveCallbackMs, 4);
});

test('both forced paths are explicitly opt-in on loopback only', () => {
  const query = '?perf=1&potatoOutput=offscreen';
  assert.equal(comparePotatoOutput('localhost', query), 'offscreen');
  assert.equal(comparePotatoOutput('127.0.0.1', query), 'offscreen');
  for (const host of ['nisfiles.vercel.app','localhost.invalid','192.168.0.20']) {
    assert.equal(comparePotatoOutput(host, query), null);
  }
  assert.equal(comparePotatoOutput('localhost','?perf=1&potatoOutput=direct'), 'direct');
  assert.equal(comparePotatoOutput('localhost','?perf=1&potatoOutput=invalid'), null);
  assert.equal(comparePotatoOutput('localhost','?potatoOutput=offscreen'), null);
  assert.equal(comparePotatoOutput('localhost','?perf=1'), null);
});

test('Potato takes a reversible user choice without any browser-wide default', () => {
  assert.equal(resolvePotatoOutput(undefined), 'direct');
  assert.equal(resolvePotatoOutput('ambiguous'), 'direct');
  assert.equal(resolvePotatoOutput('offscreen'), 'offscreen');
  assert.equal(resolvePotatoOutput('offscreen', 'direct'), 'direct');
  assert.equal(resolvePotatoOutput('direct', 'offscreen'), 'offscreen');
});
