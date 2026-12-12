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

// Tiny downward travel only. No new ray, no lateral peek and no changes to aim.
export function createStrideCamera() {
  let phase=0, weight=0, lean=0, land=0, step=0;
  return {
    y:0, roll:0,
    reset(){
      phase=weight=lean=land=step=this.y=this.roll=0;
    },
    update(dt, distance, right, rise, grounded, landed, running, crouched) {
      const ease=1-Math.exp(-dt*13);
      const pace=grounded ? Math.min(1,distance/Math.max(dt,.001)/2.4) : 0;
      weight+=((crouched ? .45 : running ? 1.3 : 1)*pace-weight)*ease;
      lean+=(Math.max(-1,Math.min(1,right/Math.max(dt,.001)/3))-lean)*ease;
      if(grounded) phase=(phase+Math.PI*distance/(running ? .88 : crouched ? .42 : .68))%(Math.PI*2);
      if(landed) land=.036;
      else land*=Math.exp(-dt*12);
      step*=Math.exp(-dt*17);
      if(grounded && !landed && rise>.035 && rise<.25) step=Math.min(.048,step+.34*rise);
      this.y=-Math.min(.052,land+step+.011*weight*Math.sin(phase)**2);
      this.roll=.0026*weight*Math.sin(phase)+.003*lean;
      if(weight+Math.abs(lean)+land+step<.00025){
        this.y=this.roll=0;
        return false;
      }
      return true;
    }
  };
}
