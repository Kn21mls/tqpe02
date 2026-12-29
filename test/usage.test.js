import assert from 'node:assert/strict';
import test from 'node:test';
import {createUsage, enabled, steps} from '../usage.js';

function page() {
  const scripts = [];
  return {scripts, location: {origin: 'https://nisfiles.example', href: 'https://nisfiles.example/index.html?room=E306DC9AB8'},
    document: {createElement: () => ({dataset: {}}), head: {append: node => scripts.push(node)}}};
}

test('nothing is counted or loaded until the owner turns it on', () => {
  assert.equal(enabled, false);
  const site = page(), count = createUsage(undefined, site);
  assert.equal(count('visit'), false);
  assert.equal(site.scripts.length, 0);
  assert.equal(site.va, undefined);
});

test('turned on, it sends only the three steps, never a room code', () => {
  const site = page(), count = createUsage(true, site);
  assert.ok(count('visit') && count('start') && count('finish'));
  assert.equal(count('visit'), false, 'one visit a page');
  assert.equal(count('name'), false);
  assert.equal(site.scripts.length, 1);
  assert.equal(site.scripts[0].dataset.disableAutoTrack, '1');
  const [[, clean], ...sent] = site.vaq.map(call => [...call]);
  assert.deepEqual(sent.map(([kind, data]) => [kind, data.path]), Object.values(steps).map(path => ['pageview', path]));
  assert.equal(clean({url: site.location.href}).url, 'https://nisfiles.example/index.html');
});
