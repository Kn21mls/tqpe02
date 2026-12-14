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

// A compliant camera mount, not a low-pass filter on player controls. Retain
// a fraction of the previous frame’s angle in the image, then catch up as the
// shoulder settles. Integrating the delta over dt avoids extra lag at low FPS.
function followRotation(offset, delta, dt, rate, compliance, limit) {
  const decay=Math.exp(-dt*rate);
  const residual=offset*decay - delta*compliance*(1-decay)/(dt*rate);
  return Math.max(-limit, Math.min(limit, residual));
}

export function createBodyCamera() {
  let strideAction=null, phaseOffset=0;
  let phase=0, weight=0, torso=0, lean=0, turn=0, land=0, step=0, descent=0;
  let lastYaw=null, lastPitch=null, lagYaw=0, lagPitch=0;
  const signed = value => Math.max(-1, Math.min(1, value));
  return {
    y:0, roll:0, yaw:0, pitch:0,
    reset(){
      const moved=this.y!==0 || this.roll!==0 || this.yaw!==0 || this.pitch!==0;
      phase=weight=torso=lean=turn=land=step=descent=lagYaw=lagPitch=0;
      this.y=this.roll=this.yaw=this.pitch=0;
      lastYaw=lastPitch=null;
      strideAction=null; phaseOffset=0;
      return moved;
    },
    update(dt, distance, right, rise, grounded, landed, running, crouched, yaw=0, action=null, pitch=0, dropAhead=0) {
      if (!(dt>0) || dt>.1 || !Number.isFinite(distance+right+rise+yaw+pitch+dropAhead) ||
          distance<0 || distance>dt*8+.08) return this.reset();
      const ease=1-Math.exp(-dt*15);
      const pace=grounded ? Math.min(1,distance/dt/2.4) : 0;
      const drive=(crouched ? .43 : running ? 1.3 : 1)*pace;
      weight+=(drive-weight)*ease;
      torso+=(drive-torso)*(1-Math.exp(-dt*9));
      lean+=((grounded ? signed(right/dt/3) : 0)-lean)*(1-Math.exp(-dt*10));
      const delta=lastYaw===null ? 0 : yaw-lastYaw;
      const tilt=lastPitch===null ? 0 : pitch-lastPitch;
      lastYaw=yaw;
      lastPitch=pitch;
      const arc=Math.atan2(Math.sin(delta),Math.cos(delta));
      // Respawn, scripted turns and rebases are cuts, not physical impulses.
      if (Math.abs(arc)>1.25 || Math.abs(tilt)>1.25) {
        lagYaw=lagPitch=turn=0;
      } else {
        lagYaw=followRotation(lagYaw,arc,dt,19,.36,.043);
        lagPitch=followRotation(lagPitch,tilt,dt,23,.28,.028);
        const bank=grounded ? signed(arc/dt/4) : 0;
        turn+=(bank-turn)*(1-Math.exp(-dt*11));
      }
      // Both the full site and standalone view use the same local sole
      // contacts as audio. Do not retime the actual animation when blending.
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
        if(grounded) phase=(phase+Math.PI*distance/(running ? .88 : crouched ? .42 : .68))%(Math.PI*2);
      }
      land=landed ? .046 : land*Math.exp(-dt*13);
      step*=Math.exp(-dt*17);
      if(grounded && !landed && rise>.035 && rise<.25) step=Math.min(.048,step+.34*rise);
      // On descent take some weight on the leading leg before crossing
      // the edge. Release that downward preload when the capsule drops.
      const lower=grounded && dropAhead>.035 && dropAhead<.25 ? Math.min(.045,dropAhead*.36) : 0;
      if (rise<-.035 || !grounded) descent=0;
      else descent+=(lower-descent)*(1-Math.exp(-dt*(lower ? 31 : 14)));
      const previous=this.y!==0 || this.roll!==0 || this.yaw!==0 || this.pitch!==0;
      if(weight+torso+Math.abs(lean)+Math.abs(turn)+land+step+descent+Math.abs(lagYaw)+Math.abs(lagPitch)<.0005){
        this.y=this.roll=this.yaw=this.pitch=lagYaw=lagPitch=0;
        return previous;
      }
      // Alternate the shoulder drop with a trailing nod as the heel loads.
      // Never translate sideways or upward: no peeking beyond the capsule.
      const sway=Math.sin(phase);
      const dip=.028*weight*sway*sway*(1+.12*sway);
      const load=weight-torso;
      this.y=-Math.min(.052, land+step+descent+dip+.032*Math.abs(load));
      this.roll=Math.max(-.045,Math.min(.045,.013*weight*sway+.013*lean+.019*turn));
      this.yaw=lagYaw+.0035*weight*Math.cos(phase);
      this.pitch=lagPitch+.006*weight*Math.cos(phase*2-.55)-.028*load-.24*land-.11*step;
      return true;
    }
  };
}
