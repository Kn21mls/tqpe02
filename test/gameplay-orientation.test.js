import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {phoneUpright, watchPhoneUpright} from '../gameplay-orientation.js';

const read = path => readFile(new URL('../dist/' + path, import.meta.url), 'utf8');
const block = html => html.match(/<aside id="turn-phone">[\s\S]*?<\/aside>/)?.[0];

test('a game pauses whenever the phone is upright and never in landscape', () => {
  const query = new EventTarget(), view = new EventTarget();
  view.matchMedia = text => { assert.equal(text, phoneUpright); return query; };
  let paused = 0;
  const check = watchPhoneUpright(() => ++paused, view);
  query.matches = false;
  check();
  query.dispatchEvent(new Event('change'));
  view.dispatchEvent(new Event('resize'));
  assert.equal(paused, 0);
  query.matches = true;
  query.dispatchEvent(new Event('change'));
  assert.equal(paused, 1);
  view.dispatchEvent(new Event('resize'));
  assert.equal(paused, 2, 'engines without orientation events still pause');
  check();
  assert.equal(paused, 3, 'a match that finishes loading upright starts paused');
});

test('every page shows the same «turn your phone» screen in both languages', async () => {
  const css = await read('turn-phone.css');
  assert.ok(css.includes(`@media ${phoneUpright}{`), 'the screen and the pause use one query');
  assert.match(css, /body \*\{visibility:hidden!important\}/);
  const expected = block(await read('welcome.html'));
  assert.match(expected, /lang="ru">Поверни телефон</);
  assert.match(expected, /lang="en">Turn your phone</);
  assert.doesNotMatch(expected, /<button|<a /, 'there is no way to stay in portrait');
  // look.html and online.html are generated: tools/build-living-landing.mjs checks them after the build.
  for (const page of ['index.html', 'room-305/index.html', '404.html']) {
    const html = await read(page);
    assert.equal(block(html), expected, page);
    assert.ok(html.includes('<link rel="stylesheet" href="/turn-phone.css">'), page);
  }
});
