import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isPrivateIPv4, lanPerfDocument, perfAccess} from '../perf-access.js';

test('LAN diagnostics require an explicit served marker, private address and query', () => {
  for (const host of ['10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.0.2']) {
    assert.equal(isPrivateIPv4(host), true, host);
    assert.equal(perfAccess(host, '?perf=1', true), true, host);
    assert.equal(perfAccess(host, '?perf=1', false), false, host);
    assert.equal(perfAccess(host, '?perf=0', true), false, host);
  }
  for (const host of ['172.15.0.1', '172.32.0.1', '192.168.1.256', '192.168.001.1',
    '192.168.1.1.example.com', 'nisfiles.vercel.app', '0.0.0.0', '127.0.0.2', '[::1]']) {
    assert.equal(isPrivateIPv4(host), false, host);
    assert.equal(perfAccess(host, '?perf=1', true), false, host);
  }
});

test('original loopback diagnostics stay opt-in', () => {
  for (const host of ['127.0.0.1', 'localhost']) {
    assert.equal(perfAccess(host, '?perf=1'), true, host);
    assert.equal(perfAccess(host, '?perf=0&potatoOutput=offscreen'), false, host);
  }
});

test('LAN markers cover the built RC07 play entry without altering ordinary pages', () => {
  for (const rc07 of [true, false]) {
    assert.equal(lanPerfDocument('/', rc07), 'index.html');
    assert.equal(lanPerfDocument('/index.html', rc07), 'index.html');
    assert.equal(lanPerfDocument('/room-305/index.html', rc07), rc07 ? 'room-305/index.html' : null);
    for (const path of ['/welcome.html', '/room-305/', '/room-305/app.js', '/%69ndex.html']) {
      assert.equal(lanPerfDocument(path, rc07), null, path);
    }
  }
});
