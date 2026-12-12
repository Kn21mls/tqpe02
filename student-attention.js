import {MathUtils} from 'three';

const natural = new Set(['idle', 'walk', 'run', 'crouch_idle', 'crouch_walk']);

// Only visible network pupils use this layer. Read the yaw already accepted
// for this peer. Nothing here looks for targets or locates another player.
export function createStudentAttention(root, seed) {
  const joints = ['spine', 'chest', 'neck', 'head', 'upper_armL', 'upper_armR', 'forearmL', 'forearmR']
    .map(name => root.getObjectByName(name));
  if (!joints.every(joint => joint?.isBone)) return null;
  const [spine, chest, neck, head, left, right, elbowL, elbowR] = joints;
  const base = joints.map(joint => joint.quaternion.clone());
  let applied = false, lead = 0, relax = 0, clock = seed * 2.4;

  return {
    restore() {
      if (!applied) return;
      for (let i = 0; i < joints.length; i++) joints[i].quaternion.copy(base[i]);
      applied = false;
    },
    pose(dt, targetYaw, bodyYaw, speed, distanceSquared, clip) {
      if (!natural.has(clip) ||
          distanceSquared >= 14 ** 2 || dt <= 0) {
        lead = relax = 0;
        return;
      }
      const offset = targetYaw - bodyYaw;
      const heading = Math.atan2(Math.sin(offset), Math.cos(offset));
      const weight = 1 - MathUtils.smoothstep(distanceSquared, 9 ** 2, 14 ** 2);
      const still = clip === 'idle' ? 1 - MathUtils.smoothstep(speed, .04, .3) : 0;
      lead = MathUtils.damp(lead, MathUtils.clamp(heading, -.48, .48), 32, dt);
      relax = MathUtils.damp(relax, still, 9, dt);
      clock += dt * (1.43 + (seed % 7) * .04);
      const ease = relax * weight;
      const breath = Math.sin(clock) * ease;
      const shift = Math.sin(clock * .48) * ease;
      const turn = lead * weight;
      for (let i = 0; i < joints.length; i++) base[i].copy(joints[i].quaternion);
      applied = true;

      // Settle into one hip without dragging the planted leg. Let the gaze
      // catch up first while the shoulders are still rounding the corner.
      spine.rotateZ(.037 * shift);
      chest.rotateY(.28 * turn + .04 * shift);
      chest.rotateX(-.034 * ease + .018 * breath);
      neck.rotateY(.32 * turn);
      head.rotateY(.56 * turn - .04 * shift);
      head.rotateZ(-.027 * shift - .09 * turn);
      head.rotateX(.015 * ease - .012 * breath);
      // Relax the elbows behind the jacket seam, then bring the hands forward.
      left.rotateX(-.12 * ease + .022 * breath - .08 * turn);
      right.rotateX(-.10 * ease - .018 * breath + .08 * turn);
      elbowL.rotateX(.18 * ease + .042 * shift);
      elbowR.rotateX(.16 * ease - .042 * shift);
      elbowL.rotateZ(.06 * ease);
      elbowR.rotateZ(-.06 * ease);
    },
  };
}
