import assert from 'node:assert/strict';
import test from 'node:test';
import {checkFiles, checkReferences} from '../tools/build-site.mjs';

const html = {'index.html': '<script type="module" src="_build/app.js"></script>',
  'mod.html': '<script type="module" src="_build/mod.js"></script>',
  'ui-kit.html': '<script type="module" src="_build/ui-kit.js"></script>',
  'welcome.html': '<script type="module" src="_build/landing.js"></script>'};
const names = ['app.js', 'mod.js', 'ui-kit.js', 'landing.js', 'room-qr.js', 'chunks/abc.js'];
const bundles = new Map(names.map(name => [name, Buffer.from('source:' + name)]));
const imports = [['app.js', 'room-qr.js'], ['app.js', 'chunks/abc.js']];

test('current HTML points only to generated entries, which resolve their generated imports', () => {
  assert.doesNotThrow(() => checkReferences(html, bundles, imports));
  assert.throws(() => checkReferences({...html, 'index.html': '<script src="app.js"></script>'},
    bundles, imports), /index.html must load its generated entry/);
  const missingQR = new Map(bundles);
  missingQR.delete('room-qr.js');
  assert.throws(() => checkReferences(html, missingQR, imports), /Missing bundle import room-qr.js/);
});

test('freshness check rejects missing, different, or leftover generated files', () => {
  assert.doesNotThrow(() => checkFiles(bundles, new Map(bundles)));
  const missing = new Map(bundles);
  missing.delete('chunks/abc.js');
  assert.throws(() => checkFiles(bundles, missing), /Missing or stale.*chunks\/abc.js/);
  const stale = new Map(bundles).set('app.js', Buffer.from('old bundle'));
  assert.throws(() => checkFiles(bundles, stale), /Missing or stale.*app.js/);
  const orphaned = new Map(bundles).set('chunks/old.js', Buffer.from('old bundle'));
  assert.throws(() => checkFiles(bundles, orphaned), /Unexpected generated file.*chunks\/old.js/);
});
