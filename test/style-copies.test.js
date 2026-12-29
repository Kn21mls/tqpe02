import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

// The lobby and the 3D pages each load their own copy of the styles.
const read = path => readFile(new URL('../dist/' + path, import.meta.url), 'utf8');

test('the game pages carry the same styles as the menu', async () => {
  for (const name of ['style', 'menu', 'settings', 'immersive', 'onboarding', 'interaction', 'play-accessibility', 'mobile-landscape']) {
    assert.equal(await read('room-305/' + name + '.css'), await read(name + '.css'), name + '.css: copy the change into dist/room-305');
  }
  // The game adds its own rules after the shared ones.
  assert.ok((await read('room-305/hud.css')).startsWith((await read('hud.css')).trimEnd()), 'hud.css');
});
