import assert from 'node:assert/strict';
import test from 'node:test';
import {bindingLabel, bindable, codeFor, exportBindings, keyHint, keyLabel, loadBindings, resetBindings, resolve, setBinding} from '../key-bindings.js';

test('defaults resolve to themselves and nothing is exported', () => {
  resetBindings();
  for (const {code} of bindable) assert.equal(resolve(code), code);
  assert.equal(resolve('Escape'), 'Escape');
  assert.deepEqual(exportBindings(), {});
  assert.equal(keyHint('E'), 'E');
});

test('a rebound key does the action and the old key stops doing it', () => {
  resetBindings();
  assert.equal(setBinding('forward', 'KeyZ'), true);
  assert.equal(resolve('KeyZ'), 'KeyW');
  assert.equal(resolve('KeyW'), null);
  assert.equal(resolve('ArrowUp'), 'ArrowUp', 'arrow keys always keep walking');
  assert.equal(bindingLabel('forward'), 'Z');
  assert.deepEqual(exportBindings(), {forward: 'KeyZ'});
  resetBindings();
});

test('taking a key that another action uses swaps the two', () => {
  resetBindings();
  setBinding('use', 'KeyQ');
  assert.equal(codeFor('use'), 'KeyQ');
  assert.equal(codeFor('items'), 'KeyE');
  assert.equal(resolve('KeyQ'), 'KeyE');
  assert.equal(resolve('KeyE'), 'KeyQ');
  assert.equal(keyHint('E'), 'Q', 'prompts show the key the player chose');
  assert.equal(keyHint('Q'), 'E');
  resetBindings();
});

test('keys that must stay free cannot be bound, unknown actions are refused', () => {
  resetBindings();
  assert.equal(setBinding('use', 'Escape'), false);
  assert.equal(setBinding('use', 'Tab'), false);
  assert.equal(setBinding('nothing', 'KeyP'), false);
  assert.equal(codeFor('use'), 'KeyE');
});

test('saved choices load, ambiguous or invalid files fall back to the defaults', () => {
  loadBindings({use: 'KeyP', emote: 'KeyU'});
  assert.equal(resolve('KeyP'), 'KeyE');
  assert.equal(resolve('KeyU'), 'KeyB');
  assert.equal(resolve('KeyE'), null);
  loadBindings({forward: 'KeyS'});
  assert.equal(resolve('KeyW'), 'KeyW', 'a clash with an unchanged key resets everything');
  loadBindings({use: 'Escape', bogus: 'KeyX'});
  assert.deepEqual(exportBindings(), {});
  loadBindings(null);
  assert.equal(keyLabel('Space', 'en'), 'Space');
  assert.equal(keyLabel('Space', 'ru'), 'Пробел');
  assert.equal(keyLabel('ShiftLeft'), 'Shift');
  resetBindings();
});

test('adding the shove key keeps an older binding that already used G', () => {
  loadBindings({use:'KeyG'});
  assert.equal(codeFor('use'),'KeyG');
  assert.equal(resolve('KeyG'),'KeyE');
  assert.notEqual(codeFor('shove'),'KeyG');
  assert.equal(resolve(codeFor('shove')),'KeyG');
  resetBindings();
});

test('adding the Seek ability does not take over a saved V binding', () => {
  loadBindings({use: 'KeyV'});
  assert.equal(codeFor('use'), 'KeyV');
  assert.notEqual(codeFor('seek-decoy'), 'KeyV');
  assert.equal(resolve(codeFor('seek-decoy')), 'KeyV');
  assert.notEqual(keyHint('V'), 'V');
  resetBindings();
});
