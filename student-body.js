import {Group} from 'three';
import {createStudentActor} from './student-model.js';
import {firstPersonBodyRear, maskFirstPersonHead, standingBodyRear} from './first-person-student.js';

// The local player's own body, drawn with the skinned student: legs when looking down, arms
// beside the view, the same clips other players see. Only the first-person geometry omits the
// head and neck; other players still see the full student. Keeps the procedural body's interface.
export function createStudentBody(gltf) {
  const actor = createStudentActor(gltf, {seed: 0});
  const root = new Group();
  const disposeGeometry = maskFirstPersonHead(actor.root);
  if (!disposeGeometry) { actor.dispose(); throw new Error('Unrecognized first-person student geometry'); }
  actor.root.position.z = standingBodyRear;
  root.add(actor.root);
  const fallDuration = gltf.animations.find(clip => clip.name === 'fall')?.duration;
  let smooth = 0;
  return {
    root,
    get clip() { return actor.clip; },
    get footstepAction() { return actor.footstepAction; },
    reset() { smooth = 0; actor.root.position.z = standingBodyRear; actor.stop(); },
    recoverFromFall() {
      this.reset();
      if (!fallDuration) return;
      // Physics supplied the visible fall. Seed its final pose without ticking a hidden
      // skeleton during the tumble; the next render can blend into the authored getup.
      actor.update(fallDuration, {fallen: true});
      actor.update(0, {});
    },
    // forward and right are the distance moved this frame in metres; weights come from body-graph.js.
    // Physical poses are supplied explicitly by local gameplay; the animation never moves the player.
    update(dt, forward, right, running, posture, weights, {seated = false, fallen = false, gripping = false, yaw, groundX, groundY, groundZ, groundAt} = {}) {
      const raw = Math.hypot(forward, right) / Math.max(dt, .001);
      smooth += (raw - smooth) * Math.min(1, dt * 12);
      const speed = smooth < .08 ? 0 : smooth;
      const motion = {
        bodyRear: firstPersonBodyRear(weights.crouch, false),
        speed, forward, right, yaw, groundX, groundY, groundZ, groundAt, crouched: weights.crouch > .5, air: weights.air > .5,
        carry: weights.carry > .5, reach: weights.reach > .5, seated, fallen, gripping,
      };
      const wasAnimated = actor.needsFrame;
      actor.update(dt, motion);
      const position = firstPersonBodyRear(weights.crouch, actor.clip === 'getup');
      const shifted = position !== actor.root.position.z;
      actor.root.position.z = position;
      // Only a body that is doing something asks for a new frame; standing still costs nothing.
      return shifted || speed > 0 || wasAnimated || actor.needsFrame || motion.crouched || motion.air;
    },
    setFurnitureGrip(contact, dt) { return actor.setFurnitureGrip(contact, dt); },
    dispose() { disposeGeometry(); actor.dispose(); },
  };
}
