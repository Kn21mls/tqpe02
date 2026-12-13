// Bind each control to its own finger. A second finger cannot replace it, and a
// normal release, cancellation or lost capture can never leave it pressed.
export function bindPointerHold(element, {canStart = () => true, onStart, onMove, onEnd} = {}) {
  let pointer = null;
  const view = element.ownerDocument?.defaultView;
  const releaseOutside = event => {
    if (event.pointerId === pointer) reset(event);
  };
  const moveOutside = event => {
    if (event.pointerId === pointer && !element.contains(event.target)) onMove?.(event);
  };
  function reset(event) {
    if (pointer === null) return;
    const previous = pointer;
    pointer = null;
    view?.removeEventListener('pointerup', releaseOutside);
    view?.removeEventListener('pointercancel', releaseOutside);
    view?.removeEventListener('pointermove', moveOutside);
    if (element.hasPointerCapture?.(previous)) {
      try { element.releasePointerCapture(previous); } catch {}
    }
    onEnd?.(event, previous);
  }
  element.onpointerdown = event => {
    if (event.button !== 0 || pointer !== null || !canStart(event)) return;
    pointer = event.pointerId;
    // Safari can refuse explicit capture during a pointer transition; a release
    // outside the control must still clear the action in that case.
    try { element.setPointerCapture(event.pointerId); } catch {}
    if (!element.hasPointerCapture?.(pointer)) {
      view?.addEventListener('pointerup', releaseOutside);
      view?.addEventListener('pointercancel', releaseOutside);
      if (onMove) view?.addEventListener('pointermove', moveOutside);
    }
    onStart?.(event);
  };
  element.onpointermove = event => {
    if (event.pointerId === pointer) onMove?.(event);
  };
  element.onpointerup = element.onpointercancel = element.onlostpointercapture = releaseOutside;
  return {reset, get active() { return pointer !== null; }};
}

// A thumb stick on screen reports a vector in -1..1 while a finger holds it.
export function createStick(element, {canStart, onChange = () => {}} = {}) {
  const value = {x: 0, y: 0};
  const knob = element.firstElementChild;
  function center() {
    value.x = value.y = 0;
    if (knob) knob.style.transform = '';
    onChange(value);
  }
  function move(event) {
    const {left, top, width, height} = element.getBoundingClientRect();
    const radius = width * .36;
    if (!(radius > 0)) return;
    let x = (event.clientX - left - width / 2) / radius, y = (event.clientY - top - height / 2) / radius;
    const length = Math.hypot(x, y);
    if (length > 1) { x /= length; y /= length; }
    value.x = x; value.y = y;
    if (knob) knob.style.transform = `translate(${x * radius}px,${y * radius}px)`;
    onChange(value);
  }
  const hold = bindPointerHold(element, {canStart, onStart: move, onMove: move, onEnd: center});
  return {value, reset: hold.reset, get active() { return hold.active; }};
}

// Pixel-equivalents of mouse movement for one frame: a small dead zone, a curve that keeps small
// pushes fine and large ones fast, and the player's touch sensitivity (percent) on top.
export const lookSpeed = 620;
export function lookDelta(x, y, dt, sensitivity = 100) {
  const shape = v => {
    const size = Math.abs(v);
    if (size < .12) return 0;
    return Math.sign(v) * ((size - .12) / .88) ** 1.6;
  };
  const scale = lookSpeed * dt * sensitivity / 100;
  return [shape(x) * scale, shape(y) * scale];
}
