import test from 'node:test';
import assert from 'node:assert/strict';
import {mountGameplayOrientation} from '../gameplay-orientation.js';

function fixture({dismissed = false, storageBlocked = false} = {}) {
  const title = {}, note = {}, button = new EventTarget();
  const media = new EventTarget();
  media.matches = true;
  let saved = dismissed ? '1' : null, focused = 0;
  const view = new EventTarget();
  view.matchMedia = query => {
    assert.match(query, /pointer: coarse/);
    assert.match(query, /orientation: portrait/);
    return media;
  };
  Object.defineProperty(view, 'sessionStorage', {get() {
    if (storageBlocked) throw Error('blocked');
    return {getItem: () => saved, setItem: (_key, value) => saved = value};
  }});
  const root = {
    hidden: true,
    ownerDocument: {activeElement: null},
    querySelector: selector => ({strong:title, p:note, button})[selector],
  };
  const orientation = mountGameplayOrientation(root, {view, onHide: () => ++focused});
  return {orientation, media, view, root, title, note, button, saved: () => saved, focused: () => focused};
}

test('only a touch portrait game gets a localized suggestion; landscape hides it without blocking entry', () => {
  const {orientation, media, root, title, button, focused} = fixture();
  orientation.localize('en');
  assert.equal(title.textContent, 'Turn your phone');
  assert.equal(root.hidden, true, 'does not surface on main menu');
  orientation.setPlaying(true);
  assert.equal(root.hidden, false);
  root.ownerDocument.activeElement = button;
  media.matches = false;
  media.dispatchEvent(new Event('change'));
  assert.equal(root.hidden, true);
  assert.equal(focused(), 1);
  orientation.localize('ru');
  assert.equal(title.textContent, 'Поверни телефон');
  media.matches = true;
  media.dispatchEvent(new Event('change'));
  assert.equal(root.hidden, false);
  orientation.setPlaying(false);
  assert.equal(root.hidden, true);
});

test('portrait can be kept for the tab, including if session storage is unavailable', () => {
  for (const storageBlocked of [false, true]) {
    const {orientation, root, media, view, button, saved} = fixture({storageBlocked});
    orientation.setPlaying(true);
    assert.equal(root.hidden, false);
    button.dispatchEvent(new Event('click'));
    assert.equal(root.hidden, true);
    assert.equal(saved(), storageBlocked ? null : '1');
    media.matches = false;
    view.dispatchEvent(new Event('resize'));
    media.matches = true;
    view.dispatchEvent(new Event('resize'));
    orientation.setPlaying(false);
    orientation.setPlaying(true);
    assert.equal(root.hidden, true);
  }
  const prior = fixture({dismissed:true});
  prior.orientation.setPlaying(true);
  assert.equal(prior.root.hidden, true);
});
