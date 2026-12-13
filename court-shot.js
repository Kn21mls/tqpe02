// Neither the hoop nor the score is an input to the throw. The same estimate
// drives the short practice arc and the release impulse. Collisions stay live.
export const courtChargeTime = 1250;

export function shotVelocity(look, power, current, out) {
  const flat = Math.hypot(look.x, look.z);
  const pitch = Math.atan2(look.y, flat);
  const lift = Math.max(0, Math.min(1, (pitch + .65) / .7));
  const angle = Math.min(1.49, pitch + .72 * lift);
  // Spend more of the gesture near a medium throw for controlled set shots.
  const p = Math.min(1, Math.max(0, power));
  const speed = 6.35 + 3.4 * (p - .6) + 9 * (p - .6) ** 3;
  const scale = speed * Math.cos(angle) / Math.max(.0001, flat);
  const carry = v => .35 * Math.max(-2, Math.min(2, v));
  return out.set(look.x * scale + carry(current.x), speed * Math.sin(angle) + carry(current.y),
    look.z * scale + carry(current.z));
}

export function courtArc(points, origin, velocity, floor) {
  let {x,y,z} = origin;
  let {x:vx,y:vy,z:vz} = velocity;
  const dt = 1/60, drag = 1/(1+.18*dt);
  let count = 0;
  for (let i=1; i<=96 && y>floor+.12; i++) {
    x += vx*dt;
    z += vz*dt;
    y += (vy - 9.81*dt*.625)*dt;
    vx *= drag;
    vy = (vy - 9.81*dt)*drag;
    vz *= drag;
    if (i%4 === 0) {
      points[count++] = x; points[count++] = y; points[count++] = z;
    }
  }
  return count/3;
}
