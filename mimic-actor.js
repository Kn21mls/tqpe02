import {readMimicCue, mimicDurationMs, mimicHopMs, mimicHopHeight, mimicWalkOffset, mimicWalkMeters} from './mimic-cue.js';
import {createStudentActor} from './student-model.js';

// A short visual-only replay. Never goes through players, labels, collision or audio.
export function createMimicActor(scene, studentModel, createActor = createStudentActor) {
  let actor, cue, until = 0, starts = 0, lastServerTime = -Infinity;

  function dispose() {
    if (!actor) return false;
    scene.remove(actor.root);
    actor.dispose();
    actor = cue = undefined;
    return true;
  }
  function pose(now, dt) {
    const elapsed = Math.max(0, now - starts - 180);
    if (cue.action === 'hop') {
      const progress = Math.min(1, elapsed / mimicHopMs);
      actor.root.position.y = cue.pose[1] + mimicHopHeight * 4 * progress * (1 - progress);
      actor.update(dt, {air: progress > 0 && progress < 1});
    } else if (cue.action === 'walk') {
      const progress = Math.min(1, elapsed / 640);
      const [dx, dz] = mimicWalkOffset(cue.pose[3]);
      actor.root.position.x = cue.pose[0] + dx * progress;
      actor.root.position.z = cue.pose[2] + dz * progress;
      actor.update(dt, {speed: progress > 0 && progress < 1 ? mimicWalkMeters / .64 : 0});
    } else if (cue.action === 'crouch') {
      actor.update(dt, {crouched: elapsed > 0 && elapsed < 780});
    } else if (cue.action === 'turn-left' || cue.action === 'turn-right') {
      const direction = cue.action === 'turn-left' ? 1 : -1;
      actor.root.rotation.y = cue.pose[3] + direction * Math.min(1, elapsed / 480) * (Math.PI / 3);
      actor.update(dt, {});
    } else {
      actor.update(dt, {emote: cue.emote});
    }
  }

  return {
    sync(value, serverTime, now) {
      if (!Number.isFinite(now) || !Number.isFinite(serverTime) || serverTime < lastServerTime) return false;
      lastServerTime = serverTime;
      const accepted = readMimicCue(value, serverTime);
      if (!accepted || !studentModel) return dispose();
      if (actor && cue.until === accepted.until) return false;
      dispose();
      cue = accepted;
      until = now + accepted.until - serverTime;
      actor = createActor(studentModel, {seed: accepted.appearance});
      actor.root.position.fromArray(accepted.pose);
      actor.root.rotation.y = accepted.pose[3];
      // Start the crossfade and advance it below before the first scene render.
      starts = until - mimicDurationMs;
      pose(now, 0);
      scene.add(actor.root);
      return true;
    },
    update(now, dt) {
      if (!actor) return false;
      if (now >= until) return dispose();
      pose(now, dt);
      return true;
    },
    dispose,
  };
}
