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
  const dx = rate ? raw * rate : 0, dz = rate ? side * rate : 0;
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
  if (/carpet|rubber|fabric/i.test(material)) return .94;
  if (/wood|oak|parquet/i.test(material)) return .82;
  if (/glass|polished|ceramic/i.test(material)) return .63;
  return .77;
}
