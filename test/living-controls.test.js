import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {renderLivingLanding} from '../tools/build-living-landing.mjs';

const source = await readFile(new URL('../dist/living-school.html', import.meta.url), 'utf8');
const landing = renderLivingLanding(source);

test('only the main game link advertises Enter; preview remains independently operable', () => {
  const header = landing.match(/<header class="topbar">([\s\S]*?)<\/header>/)[1];
  assert.match(header, /id="open-room305"/);
  assert.match(header, /id="open-rooms"/);
  assert.doesNotMatch(header, /id="enter-game"/);
  assert.equal((landing.match(/aria-keyshortcuts="Enter"/g) || []).length, 1);
  assert.match(landing, /<div class="action"><a id="enter-game" [^>]*aria-keyshortcuts="Enter"/);
  assert.match(landing, /<button id="launch" aria-labelledby="preview-label"/);
  assert.match(landing, /<b lang="ru">Осмотреться<\/b><b lang="en">Look around<\/b>/);
});

test('Enter activates the real link on the selected mode or bare menu, not in other controls', () => {
  const script = landing.match(/<script id="living-shortcuts">([\s\S]*?)<\/script>/)[1];
  let listener, modal, clicks = 0;
  const body = {dataset: {view: 'menu', transition: 'idle'}};
  const selected = {closest: query => query === '#modes .mode[aria-pressed=true]'};
  const document = {
    body, querySelector: query => query === 'dialog[open]' && modal,
    addEventListener(name, fn, capture) {
      assert.equal(name, 'keydown');
      assert.equal(capture, true);
      listener = fn;
    },
    getElementById(id) {
      assert.equal(id, 'enter-game');
      return {click: () => clicks++};
    },
  };
  vm.runInNewContext(script, {document});
  const press = (options = {}) => listener({
    key: 'Enter', target: body, preventDefault() {}, stopPropagation() {}, ...options,
  });
  press();
  body.dataset.transition = 'mode';
  press({target: selected});
  assert.equal(clicks, 2);
  for (const flags of [
    {key: 'ArrowDown'}, {defaultPrevented: true}, {repeat: true}, {isComposing: true},
    {ctrlKey: true}, {metaKey: true}, {shiftKey: true}, {altKey: true},
    {target: {closest: () => null}},
  ]) press(flags);
  modal = true;
  press();
  modal = false;
  body.dataset.transition = 'enter';
  press();
  body.dataset.view = 'pov';
  body.dataset.transition = 'idle';
  press();
  assert.equal(clicks, 2);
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
