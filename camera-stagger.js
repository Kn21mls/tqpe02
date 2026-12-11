// Presentation offsets only; the existing hit, movement and recovery state is untouched.
export function cameraStagger(time, strength, {reducedMotion = false, flying = false, monitorBob = null} = {}) {
  if (reducedMotion) return {roll: 0, y: 0};
  const roll = time > 0 ? Math.sin((1.2 - time) * 22) * time * .16 * strength : 0;
  const y = flying ? 0 : monitorBob ?? (time > 0 ? -time * .42 * strength : 0);
  return {roll, y};
}

// Standing eye/feet are already chosen by physics; this is presentation only.
export function prepareRecoveryCameraOffset(out, fallenEye, standingEye, reducedMotion = false) {
  if (reducedMotion) return out.set(0,0,0);
  const x=fallenEye.x-standingEye.x, y=fallenEye.y-standingEye.y, z=fallenEye.z-standingEye.z;
  if (![x,y,z].every(Number.isFinite)) return out.set(0,0,0);
  const planar=Math.hypot(x,z), scale=planar>.18?.18/planar:1;
  return out.set(x*scale,Math.min(0,Math.max(-.62,y)),z*scale);
}

export function keepRecoveryCameraClear(eye, offset, ray, end, cast, suppressed) {
  const distance=offset.length();
  if (!distance) return false;
  if (suppressed || cast(eye,ray.copy(offset).multiplyScalar(1/distance),distance+.09) ||
      cast(end.copy(eye).add(offset),ray.negate(),distance+.09)) {
    offset.set(0,0,0);
    return false;
  }
  return true;
}
