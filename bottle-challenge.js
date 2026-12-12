export const bottlePracticeGoal = 3;
export const bottlePracticeLimit = 5;
export const bottlePracticeEnabled = search => new URLSearchParams(search).get('bottleChallenge') === '1';

// Voluntary, untimed drill built solely from the existing physical flight and
// landing events. The ordinary Bottle Flip streak and local record are separate.
export function createBottleChallenge() {
  let phase = 'idle', landed = 0, used = 0, inFlight = false;
  function reset(next) {
    phase = next;
    landed = used = 0;
    inFlight = false;
  }
  function finish(success) {
    inFlight = false;
    used++;
    if (success) landed++;
    if (landed === bottlePracticeGoal) phase = 'completed';
    else if (used === bottlePracticeLimit) phase = 'failed';
  }
  return {
    start: () => reset('running'),
    cancel: () => reset('idle'),
    state: () => ({phase, landed, used, inFlight}),
    observe(outcome) {
      if (phase !== 'running') return false;
      if (outcome === 'flight') {
        // A new throw can replace an unresolved physical attempt. The old
        // throw still costs a try and the new one cannot bypass the limit.
        if (inFlight) finish(false);
        if (phase === 'running') inFlight = true;
        return true;
      }
      // A result from before start or after a restart does not count.
      if (!inFlight || (outcome !== 'landed' && outcome !== 'missed')) return false;
      finish(outcome === 'landed');
      return true;
    },
  };
}
