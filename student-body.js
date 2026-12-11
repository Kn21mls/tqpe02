import {Group} from 'three';
import {createStudentActor} from './student-model.js';

// The local player's own body, drawn with the skinned student: legs when looking down, arms
// beside the view, the same clips other players see. The head is collapsed so the camera, which
// sits where the head is, never looks out from inside it. It offers the same calls as the older
// procedural body (player-legs.js), so tour.js can use either.
export function createStudentBody(gltf) {
  const actor = createStudentActor(gltf, {seed: 0});
  const root = new Group();
  // The model faces -Z like the camera; a hand's width behind it keeps the chest out of the view.
  actor.root.position.z = .1;
  root.add(actor.root);
  actor.root.getObjectByName('head')?.scale.setScalar(.0001);
  const fallDuration = gltf.animations.find(clip => clip.name === 'fall')?.duration;
  let smooth = 0;
  return {
    root,
    get clip() { return actor.clip; },
    reset() { smooth = 0; actor.stop(); },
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
    update(dt, forward, right, running, posture, weights, {seated = false, fallen = false} = {}) {
      const raw = Math.hypot(forward, right) / Math.max(dt, .001);
      smooth += (raw - smooth) * Math.min(1, dt * 12);
      const speed = smooth < .08 ? 0 : smooth;
      const motion = {
        speed, crouched: weights.crouch > .5, air: weights.air > .5,
        carry: weights.carry > .5, reach: weights.reach > .5, seated, fallen,
      };
      const wasAnimated = actor.needsFrame;
      actor.update(dt, motion);
      // Only a body that is doing something asks for a new frame; standing still costs nothing.
      return speed > 0 || wasAnimated || actor.needsFrame || motion.crouched || motion.air;
    },
    dispose() { actor.dispose(); },
  };
}
