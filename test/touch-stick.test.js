import assert from 'node:assert/strict';
import test from 'node:test';
import {bindPointerHold, createStick, lookDelta, lookSpeed} from '../touch-stick.js';

function fixture(view = new EventTarget(), capture = true) {
  let pointer;
  const element = {
    ownerDocument: {defaultView: view},
    firstElementChild: {style: {}},
    getBoundingClientRect: () => ({left: 0, top: 0, width: 100, height: 100}),
    setPointerCapture(id) { if (!capture) throw new Error('capture unavailable'); pointer = id; },
    hasPointerCapture: id => pointer === id,
    releasePointerCapture(id) { pointer = undefined; element.onlostpointercapture({pointerId:id, type:'lostpointercapture'}); },
    contains: child => child === element,
  };
  const event = (pointerId, type, down = false) => ({pointerId, type, button: 0, clientX: down ? 50 : 86, clientY: down ? 14 : 50});
  return {element, event};
}

test('a second finger can operate a different control but cannot release the first', () => {
  const move = fixture(), look = fixture(), jump = fixture();
  const moveStick = createStick(move.element), lookStick = createStick(look.element);
  let jumps = 0;
  const heldJump = bindPointerHold(jump.element, {onStart: () => ++jumps});
  move.element.onpointerdown(move.event(1, 'pointerdown', true));
  look.element.onpointerdown(look.event(2, 'pointerdown'));
  jump.element.onpointerdown(jump.event(3, 'pointerdown'));
  jump.element.onpointerdown(jump.event(4, 'pointerdown'));
  move.element.onpointercancel(move.event(3, 'pointercancel'));
  jump.element.onpointerup(jump.event(4, 'pointerup'));
  assert.equal(moveStick.value.y, -1);
  assert.equal(lookStick.value.x, 1);
  assert.equal(heldJump.active, true);
  assert.equal(jumps, 1);
  jump.element.onpointerup(jump.event(3, 'pointerup'));
  assert.equal(heldJump.active, false);
  assert.equal(moveStick.active, true);
  move.element.onlostpointercapture(move.event(1, 'lostpointercapture'));
  assert.deepEqual(moveStick.value, {x: 0, y: 0});
  assert.equal(move.element.firstElementChild.style.transform, '');
  assert.equal(lookStick.active, true);
  lookStick.reset();
  assert.deepEqual(lookStick.value, {x: 0, y: 0});
});

test('without pointer capture, a release outside ends a hold exactly once', () => {
  const view = new EventTarget(), {element, event} = fixture(view, false);
  const endings = [];
  const hold = bindPointerHold(element, {onEnd: e => endings.push(e?.type ?? 'reset')});
  const outside = pointerId => {
    const e = new Event('pointerup');
    Object.defineProperty(e, 'pointerId', {value: pointerId});
    view.dispatchEvent(e);
  };
  element.onpointerdown(event(10, 'pointerdown'));
  outside(11);
  assert.equal(hold.active, true);
  outside(10);
  element.onpointercancel(event(10, 'pointercancel'));
  assert.equal(hold.active, false);
  assert.deepEqual(endings, ['pointerup']);
  element.onpointerdown(event(12, 'pointerdown'));
  hold.reset();
  outside(12);
  assert.deepEqual(endings, ['pointerup', 'reset']);
});

test('a resting thumb does not turn the view, a full push turns at the set speed', () => {
  assert.deepEqual(lookDelta(0, 0, 1 / 60), [0, 0]);
  assert.deepEqual(lookDelta(.1, -.1, 1 / 60), [0, 0], 'inside the dead zone');
  const [x, y] = lookDelta(1, 0, 1, 100);
  assert.ok(Math.abs(x - lookSpeed) < 1e-9 && y === 0);
});

test('small pushes stay fine, direction is kept, sensitivity scales the speed, frame time is respected', () => {
  const [half] = lookDelta(.5, 0, 1, 100);
  assert.ok(half > 0 && half < lookSpeed * .3, 'half a push is well under half the speed: ' + half);
  assert.ok(lookDelta(-1, 0, 1)[0] < 0 && lookDelta(0, -1, 1)[1] < 0);
  assert.ok(Math.abs(lookDelta(1, 0, 1, 200)[0] - 2 * lookSpeed) < 1e-9);
  assert.ok(Math.abs(lookDelta(1, 0, 1 / 30)[0] - lookDelta(1, 0, 1 / 60)[0] * 2) < 1e-9, 'twice the time, twice the turn');
});
