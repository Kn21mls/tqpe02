export const tennisVolleyGoal = 3;
export const tennisVolleyEnabled = query => new URLSearchParams(query).get('tennisVolley') === '1';

// The optional drill is separate from normal streaks: a throw must begin
// during this attempt, then return from a wall and be caught before support.
export function createTennisVolley() {
  let phase = 'idle', catches = 0, pending = false;
  function reset(next) { phase = next; catches = 0; pending = false; }
  return {
    start: () => reset('running'),
    cancel: () => reset('idle'),
    state: () => ({phase, catches}),
    observe(event) {
      if (phase !== 'running') return false;
      if (event === 'launch') { pending = true; return false; }
      if (event === 'reset') {
        const changed = catches !== 0;
        catches = 0;
        pending = false;
        return changed;
      }
      if (event !== 'clean' || !pending) return false;
      pending = false;
      if (++catches >= tennisVolleyGoal) phase = 'completed';
      return true;
    },
  };
}
