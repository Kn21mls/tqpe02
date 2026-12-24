import {pupilStepMarkers} from './footstep-phase.js';

// Presentation offsets only; the existing hit, movement and recovery state is untouched.
export function cameraStagger(time, strength, {reducedMotion = false, flying = false, monitorBob = null, monitorRoll = 0} = {}) {
  if (reducedMotion) return {roll: 0, y: 0};
  const roll = time > 0 ? Math.sin((1.2 - time) * 22) * time * .16 * strength : flying ? 0 : monitorRoll;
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

// The lens follows the player's gaze exactly: no lag, lean or turn bank. Only
// the walk itself is felt, a short drop onto each sole and a slight shoulder
// roll, plus the soft landing and stair cushioning of the stride camera.
const stepDip=.028, stepRoll=.003;
export function createSteadyCamera() {
  let action=null, offset=0, phase=0, weight=0, land=0, step=0;
  return {
    y:0, roll:0,
    reset(){
      const moved=this.y!==0 || this.roll!==0;
      phase=offset=weight=land=step=this.y=this.roll=0;
      action=null;
      return moved;
    },
    update(dt, distance, rise, grounded, landed, running, crouched, gait=null) {
      if (!(dt>=1e-6) || dt>.1 || !Number.isFinite(distance+rise) ||
          distance<0 || distance>dt*8+.08) return this.reset();
      const pace=grounded ? Math.min(1,distance/dt/1.2)*(crouched ? .5 : 1) : 0;
      weight+=(pace-weight)*(1-Math.exp(-dt*12));
      // Drop on the same sole contacts as the audible steps. A clip change
      // eases into the new phase instead of retiming the animation.
      const clip=grounded && distance>.0001 ? gait?.getClip() : null;
      const markers=clip && pupilStepMarkers(clip.name);
      if(markers && clip.duration>0 && gait.time>=0 && gait.time<clip.duration && gait.getEffectiveWeight()>=.5){
        const target=2*Math.PI*(gait.time/clip.duration-markers[0])+Math.PI/2;
        if(action!==gait){
          offset=Math.atan2(Math.sin(phase-target),Math.cos(phase-target));
          action=gait;
        }
        offset*=Math.exp(-dt*16);
        phase=target+offset;
      } else {
        action=null;
        if(grounded) phase=(phase+Math.PI*distance/(running ? .88 : crouched ? .42 : .68))%(Math.PI*2);
      }
      land=landed ? .036 : land*Math.exp(-dt*12);
      step*=Math.exp(-dt*17);
      if(grounded && !landed && rise>.035 && rise<.25) step=Math.min(.048,step+.34*rise);
      const previous=this.y!==0 || this.roll!==0;
      if(weight+land+step<.0005){
        this.y=this.roll=0;
        return previous;
      }
      // Never above or beside the collision eye: no peeking over cover.
      this.y=-Math.min(.052,land+step+stepDip*weight*(1-Math.abs(Math.cos(phase))));
      this.roll=stepRoll*weight*Math.cos(phase);
      return true;
    }
  };
}
