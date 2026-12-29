import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {renderLivingLanding} from '../tools/build-living-landing.mjs';

const source = await readFile(new URL('../dist/living-school.html', import.meta.url), 'utf8');
const landing = renderLivingLanding(source);

test('Enter looks around, and the button says so', () => {
  const header = landing.match(/<header class="topbar">([\s\S]*?)<\/header>/)[1];
  assert.doesNotMatch(header, /id="enter-game"/);
  assert.match(landing, /<div class="action"><a id="enter-game" /);
  assert.equal((landing.match(/aria-keyshortcuts="Enter"/g) || []).length, 1);
  assert.match(landing, /<button id="launch" aria-labelledby="preview-label" aria-keyshortcuts="Enter"/);
  assert.match(landing, /<b lang="ru">Осмотреться<\/b><b lang="en">Look around<\/b>/);
});

test('only explicit language changes carry into the game and blocked storage is safe', () => {
  const script = landing.match(/<script id="living-language">([\s\S]*?)<\/script>/)[1];
  let click;
  const document = {
    documentElement: {lang: 'ru'},
    getElementById(id) {
      assert.equal(id, 'settings');
      return {addEventListener(name, fn) { assert.equal(name, 'click'); click = fn; }};
    },
  };
  const changes = [];
  const localStorage = {setItem: (key, value) => changes.push([key, value])};
  vm.runInNewContext(script, {document, localStorage});
  click({target: {closest: () => null}});
  assert.deepEqual(changes, []);
  const choose = lang => {
    document.documentElement.lang = lang;
    click({target: {closest: query => query === '#language'}});
  };
  choose('en');
  choose('ru');
  choose('unknown');
  assert.deepEqual(changes, [['nisLanguage', 'en'], ['nisLanguage', 'ru']]);
  localStorage.setItem = () => { throw new Error('storage disabled'); };
  assert.doesNotThrow(() => choose('en'));
});
