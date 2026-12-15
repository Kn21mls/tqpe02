import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('the room selector, solo and loading screen do not use the old tape artwork', async () => {
  for (const path of ['dist/index.html', 'dist/room-305/index.html']) {
    const html = await read(path);
    assert.match(html, /class="scene-loading-background"/);
    assert.doesNotMatch(html, /tape-still|tape-preview|screen-fx/);
  }
  for (const path of ['dist/style.css', 'dist/room-305/style.css']) {
    const css = await read(path);
    assert.doesNotMatch(css, /logo-texture|screen-fx|tape-preview/);
  }
  assert.doesNotMatch(await read('dist/mod.html'), /class="screen-fx"/);
  assert.doesNotMatch(await read('app.js'), /tape-still/);
});
