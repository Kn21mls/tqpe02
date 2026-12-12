// Contact markers from actual corrected student-v2 skinned sole trajectories.
// These are descending entries into the rearward, below-the-other-foot stance
// (test/student-gait.test.js): L at 92/240 walk or 94/240 run; R half a cycle later.
// Grip walk changes only arm tracks. Crouch and alternate rigs use distance.
const walk = Object.freeze([92 / 240, 212 / 240]);
const run = Object.freeze([94 / 240, 214 / 240]);
const contacts = Object.freeze({walk, grip_walk: walk, run});
const minSpacing = .09;

export function pupilStepMarkers(clip) {
  return Object.hasOwn(contacts, clip) ? contacts[clip] : null;
}

// A purely local sound clock. It does not send positions or modify AI hearing.
// One contact at most in a frame, including after a hitch. Walk/run/crouch
// switches never carry distance debt into the new clip.
export function createFootstepClock() {
  let lastAction = null, previous = null, accumulated = 0, lastFallback = 0;
  let sinceStep = Infinity;
  function reset() {
    lastAction = previous = null;
    accumulated = lastFallback = 0;
    sinceStep = Infinity;
  }
  return {
    reset,
    update(dt, travelled, action, fallbackStride) {
      sinceStep += dt;
      if (!(travelled > .0001)) {
        lastAction = previous = null;
        accumulated = lastFallback = 0;
        return false;
      }
      const clip = action?.getClip();
      const markers = clip && pupilStepMarkers(clip.name);
      let fired = false;
      if (markers && clip.duration > 0) {
        const phase = action.time / clip.duration;
        if (!Number.isFinite(phase) || phase < 0 || phase >= 1) { reset(); return false; }
        // The pose must be recognisably the selected clip. Do not play a
        // contact crossed by a barely visible action during a crossfade.
        if (lastAction === action && previous !== null && action.getEffectiveWeight() >= .5) {
          const span = phase >= previous ? phase - previous : 1 - previous + phase;
          // Fixed-step animation normally advances <= .15 cycles here. A
          // seek/rebase (e.g. an action reused after stopping) isn't a step.
          if (span <= .25) {
            fired = markers.some(marker => phase >= previous
              ? previous < marker && marker <= phase
              : previous < marker || marker <= phase);
          }
        }
        lastAction = action;
        previous = phase;
        accumulated = lastFallback = 0;
      } else {
        lastAction = previous = null;
        if (!(fallbackStride > 0)) return false;
        if (fallbackStride !== lastFallback) accumulated = 0;
        lastFallback = fallbackStride;
        accumulated += travelled;
        if (accumulated >= fallbackStride) {
          accumulated %= fallbackStride;
          fired = true;
        }
      }
      if (!fired || sinceStep < minSpacing) return false;
      sinceStep = 0;
      return true;
    },
  };
}
