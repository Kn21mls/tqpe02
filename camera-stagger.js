import {pupilStepMarkers} from './footstep-phase.js';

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

// Mount motion belongs to the rendered frame only. No look lag, lateral
// obstruction bypass, animation randomness or idle breathing loop.
export function createBodyCamera() {
  let strideAction=null, phaseOffset=0;
  let phase=0, weight=0, torso=0, lean=0, turn=0, lastYaw=null, land=0, step=0;
  const signed = value => Math.max(-1, Math.min(1, value));
  return {
    y:0, roll:0,
    reset(){
      const moved=this.y!==0 || this.roll!==0;
      phase=weight=torso=lean=turn=land=step=this.y=this.roll=0;
      lastYaw=null;
      strideAction=null; phaseOffset=0;
      return moved;
    },
    update(dt, distance, right, rise, grounded, landed, running, crouched, yaw=0, action=null) {
      if (!(dt>0) || dt>.1 || !Number.isFinite(distance+right+rise+yaw) ||
          distance<0 || distance>dt*8+.08) return this.reset();
      const ease=1-Math.exp(-dt*15);
      const pace=grounded ? Math.min(1,distance/dt/2.4) : 0;
      const drive=(crouched ? .43 : running ? 1.3 : 1)*pace;
      weight+=(drive-weight)*ease;
      // The slower torso follows the same target; their difference is a
      // short compression at starts/stops, independent of frame cadence.
      torso+=(drive-torso)*(1-Math.exp(-dt*9));
      lean+=((grounded ? signed(right/dt/3) : 0)-lean)*(1-Math.exp(-dt*10));
      const delta=lastYaw===null ? 0 : yaw-lastYaw;
      lastYaw=yaw;
      const arc=Math.atan2(Math.sin(delta),Math.cos(delta));
      const bank=grounded && Math.abs(arc)<.7 ? signed(arc/dt/3) : 0;
      turn+=(bank-turn)*(1-Math.exp(-dt*9));
      // Use the same sole contacts as the student's footstep clock. Ease
      // only the phase difference on clip changes, never the clip itself.
      const clip=grounded && distance>.0001 ? action?.getClip() : null;
      const markers=clip && pupilStepMarkers(clip.name);
      if(markers && clip.duration>0 && action.time>=0 && action.time<clip.duration &&
          action.getEffectiveWeight()>=.5){
        const target=2*Math.PI*(action.time/clip.duration-markers[0])+Math.PI/2;
        if(strideAction!==action) {
          phaseOffset=Math.atan2(Math.sin(phase-target),Math.cos(phase-target));
          strideAction=action;
        }
        phaseOffset*=Math.exp(-dt*16);
        phase=target+phaseOffset;
      } else {
        strideAction=null;
        if(grounded && !markers) phase=(phase+Math.PI*distance/(running ? .88 : .68))%(Math.PI*2);
      }
      land=landed ? .032 : land*Math.exp(-dt*13);
      step*=Math.exp(-dt*17);
      if(grounded && !landed && rise>.035 && rise<.25) step=Math.min(.048,step+.34*rise);
      const previous=this.y!==0 || this.roll!==0;
      if(weight+torso+Math.abs(lean)+Math.abs(turn)+land+step<.0005){
        this.y=this.roll=0;
        return previous;
      }
      // Slightly different load on alternating feet; no time-based noise.
      const sway=Math.sin(phase);
      const dip=.012*weight*sway*sway*(1+.12*sway);
      this.y=-Math.min(.052, land+step+dip+.016*Math.abs(weight-torso));
      this.roll=.0023*weight*sway+.00165*lean+.0021*turn;
      return true;
    }
  };
}
