// A thumb stick on screen: it reports a vector in -1..1 while a finger holds it, and nothing
// otherwise. The look stick turns that deflection into a steady turning speed.
export function createStick(element, {canStart = () => true, onChange = () => {}} = {}) {
  const value = {x: 0, y: 0};
  let pointer = null;
  const knob = element.firstElementChild;
  function reset() {
    pointer = null;
    value.x = value.y = 0;
    if (knob) knob.style.transform = '';
    onChange(value);
  }
  function move(event) {
    if (event.pointerId !== pointer) return;
    const {left, top, width, height} = element.getBoundingClientRect();
    const radius = width * .36;
    let x = (event.clientX - left - width / 2) / radius, y = (event.clientY - top - height / 2) / radius;
    const length = Math.hypot(x, y);
    if (length > 1) { x /= length; y /= length; }
    value.x = x; value.y = y;
    if (knob) knob.style.transform = `translate(${x * radius}px,${y * radius}px)`;
    onChange(value);
  }
  element.onpointerdown = event => {
    if (pointer !== null || !canStart()) return;
    try { element.setPointerCapture(event.pointerId); } catch {}   // a pointer that cannot be captured still steers
    pointer = event.pointerId;
    move(event);
  };
  element.onpointermove = move;
  element.onpointerup = element.onpointercancel = element.onlostpointercapture = event => {
    if (event.pointerId === pointer) reset();
  };
  return {value, reset, get active() { return pointer !== null; }};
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
