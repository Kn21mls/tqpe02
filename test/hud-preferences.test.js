import test from 'node:test';
import assert from 'node:assert/strict';
import {applyHudPreferences, readHudPreferences} from '../hud-preferences.js';

test('version-one settings retain gameplay values while new HUD values get safe defaults', () => {
  const old = {quality: 'potato', touchSensitivity: 170, keys: {forward: 'KeyZ'}, effects: false};
  assert.deepEqual({...old, ...readHudPreferences(old)}, {...old,
    'hud-mode': 'standard', 'hud-size': 'standard', 'hud-opacity': 'standard',
    'touch-look': 'swipe', 'hud-reduced-motion': false,
  });
  assert.deepEqual(readHudPreferences({
    'hud-mode': 'off', 'hud-size': 'constructor', 'hud-opacity': 'none',
    'touch-look': 'unrecognized', 'hud-reduced-motion': 'true',
  }), readHudPreferences());
});

test('settings scope backdrop opacity, display mode and reduced motion without changing DOM semantics', () => {
  const props = {}, classes = {};
  const tour = {
    dataset: {}, style: {setProperty: (key, value) => props[key] = value},
    ownerDocument: {documentElement: {classList: {toggle: (key, enabled) => classes[key] = enabled}}},
  };
  applyHudPreferences(tour, {
    'hud-mode': 'minimal', 'hud-size': 'large', 'hud-opacity': 'light',
    'touch-look': 'stick', 'hud-reduced-motion': true,
  });
  assert.deepEqual(tour.dataset, {gameHud: 'minimal', touchLook: 'stick'});
  assert.deepEqual(props, {'--game-hud-scale': 1.15, '--game-hud-opacity': .75});
  assert.equal(classes['game-reduced-motion'], true);
});
