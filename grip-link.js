// A bounded, horizontal spring between a real contact on the furniture and
// the player's arms. The hand goal changes only with actual body travel.
// The goal is never attached to the eye or fed into a position setter.
export const gripReach = 1.9;
export const gripYield = .34;
const stiffness = 3650;
const damping = 240;
const maximumEffort = 640;
const yawStep = 1.25;
const yawArm = .65;
const maximumWalk = 1.55;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function createGripLink(point, yaw) {
  return {x: point.x, z: point.z, yaw, vx: 0, vz: 0, active: false, stretch: 0, effort: 0};
}

export function moveGripGoal(link, point, body, frame, dt) {
  const nextYaw = Number.isFinite(frame.yaw) ? frame.yaw : link.yaw;
  const priorYaw = link.yaw;
  link.yaw = nextYaw;
  link.active = frame.active === true;
  const raw = frame.dx, side = frame.dz;
  const travelled = Number.isFinite(raw) && Number.isFinite(side) ? Math.hypot(raw, side) : 0;
  if (!link.active || !Number.isFinite(dt) || dt <= 0) {
    // Any remaining furniture movement is Rapier momentum, not stored energy
    // from a previous direction. A stationary player does not tow the sofa.
    link.x = point.x; link.z = point.z;
    link.vx = link.vz = link.effort = link.stretch = 0;
    return;
  }
  const rate = travelled > 0 ? Math.min(1, maximumWalk * dt / travelled) : 0;
  let dx = rate ? raw * rate : 0, dz = rate ? side * rate : 0;
  // Close the arms gradually as the feet move. A distant grip should not
  // leave the hands a metre behind the selected face for the entire pull.
  // Never pull an object just by standing still or looking around.
  const ax = body.x - point.x, az = body.z - point.z;
  const length = Math.hypot(ax, az);
  if (length > .72 && travelled > 0) {
    const takeUp = Math.min(length - .72, Math.max(0, (ax*dx + az*dz) / length) * .48, .4 * dt);
    dx += ax / length * takeUp;
    dz += az / length * takeUp;
  }
  let twistX = 0, twistZ = 0;
  if (travelled > .0005 && Number.isFinite(nextYaw) && Number.isFinite(priorYaw)) {
    const angle = nextYaw - priorYaw;
    const turn = clamp(Math.atan2(Math.sin(angle), Math.cos(angle)), -yawStep * dt, yawStep * dt);
    const armX = link.x - body.x, armZ = link.z - body.z;
    const armScale = Math.min(1, yawArm / Math.max(.001, Math.hypot(armX, armZ)));
    twistX = ((Math.cos(turn) - 1) * armX + Math.sin(turn) * armZ) * armScale;
    twistZ = (-Math.sin(turn) * armX + (Math.cos(turn) - 1) * armZ) * armScale;
  }
  link.x += dx + twistX;
  link.z += dz + twistZ;
  link.vx = (dx + twistX) / dt;
  link.vz = (dz + twistZ) / dt;
}

export function gripImpulse(link, point, velocity, dt, out) {
  out.x = out.y = out.z = 0;
  if (!link.active) return out;
  let dx = link.x - point.x, dz = link.z - point.z;
  const stretch = Math.hypot(dx, dz);
  link.stretch = Math.min(1, stretch / gripYield);
  if (stretch > gripYield) {
    const k = gripYield / stretch;
    dx *= k;
    dz *= k;
    // Compliance at full extension: no unbounded wind-up behind a wall.
    link.x = point.x + dx; link.z = point.z + dz;
  }
  const x = dx * stiffness + (link.vx - velocity.x) * damping;
  const z = dz * stiffness + (link.vz - velocity.z) * damping;
  const effort = Math.hypot(x, z);
  link.effort = Math.min(1, effort / maximumEffort);
  const scale = dt * (effort > maximumEffort ? maximumEffort / effort : 1);
  out.x = x * scale;
  out.z = z * scale;
  return out;
}

export function furnitureSurfaceFriction(material) {
  if (material === '77 · Антрацитовый ворс' || material === 'V15 • спортивное покрытие' || /carpet|rubber|fabric/i.test(material)) return .94;
  if (material === 'hall_maple' || /wood|oak|parquet/i.test(material)) return .82;
  if (/glass|polished|ceramic/i.test(material)) return .63;
  return .77;
}

// R and the wheel twist a load about the held point. Accumulate a small
// angle, not an orientation setter. The solver still resolves every contact.
export function requestTurn(prop, angle) {
  if (!Number.isFinite(angle) || !angle) return false;
  const prior = prop.turn;
  prop.turn = {remaining: clamp((prior?.remaining ?? 0) + angle, -Math.PI / 2, Math.PI / 2),
    previous: prop.body.rotation(), stalled: 0, age: 0, load: 0};
  return true;
}

export function stepTurn(prop, dt, onFloor) {
  const turn = prop.turn;
  if (!turn) return;
  const body = prop.body, q = body.rotation(), p = turn.previous;
  // Twist component of q * inverse(p) about world up, including tilted chairs.
  const y = q.y*p.w - q.w*p.y + q.x*p.z - q.z*p.x;
  const w = q.w*p.w + q.x*p.x + q.y*p.y + q.z*p.z;
  const moved = 2 * Math.atan2(y * Math.sign(w), Math.abs(w));
  turn.previous = q;
  turn.remaining -= moved;
  turn.age += dt;
  turn.stalled = Math.abs(moved) < .001 ? turn.stalled + dt : 0;
  const inverse = body.effectiveWorldInvInertia().m22;
  if (turn.stalled > .28 || turn.age > 1.8 || !(inverse > 0)) {
    prop.turn = null;
    return;
  }
  const speed = body.angvel().y;
  const limit = onFloor ? 1.25 : 2.7;
  const target = clamp(8 * turn.remaining, -limit, limit);
  const error = target - speed;
  const drive = error * (1 - Math.exp(-34 * dt)) / inverse;
  // Integrate only while working against friction. Unwind on reversal.
  // A wall cannot store extra torque after the motor stalls.
  const torque = onFloor ? maximumEffort * .56 : 34;
  if (onFloor) {
    if (turn.load * target < 0) turn.load = 0;
    turn.load = clamp(turn.load + error * dt * 460 / inverse, -torque, torque);
  }
  body.applyTorqueImpulse({x:0, y:clamp(drive + turn.load * dt, -torque*dt, torque*dt), z:0}, true);
  if (Math.abs(turn.remaining) < .018 && Math.abs(speed) < .16) prop.turn = null;
}
