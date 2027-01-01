import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gameModes, offeredModes} from '../game-modes.js';
import {menuCopy} from '../menu-copy.js';

test('play screen exposes exactly the implemented modes without retired placeholders', () => {
  const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  const screen = html.match(/<section class="screen" id="screen-play"[\s\S]+?<\/ul>/)?.[0];
  assert.ok(screen);
  assert.deepEqual([...screen.matchAll(/<button class="cam[^"]*"[^>]+data-mode="([^"]+)"/g)].map(match => match[1]),
    ['free', 'hunt', 'chaos', 'seek', 'operators']);
  assert.deepEqual(Object.keys(gameModes), ['free', 'hunt', 'chaos', 'seek', 'operators']);
  assert.deepEqual([...offeredModes], ['free', 'hunt', 'seek', 'operators']);
  assert.doesNotMatch(html, /data-dev=|id="dev-note"|Выживание|Побег из школы/i);
  for (const copy of [menuCopy.en, menuCopy.ru]) {
    for (const key of ['survival', 'escape', 'modeSurvival', 'modeEscape']) assert.equal(Object.hasOwn(copy, key), false);
  }
});
