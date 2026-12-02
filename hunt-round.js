export function createHuntRound({taskCount, seconds = 90, headStart = 7}) {
  const done = new Set();
  let time = headStart + seconds;
  let result = '';
  return {
    get state() {
      return {
        phase: result ? 'finished' : time > seconds ? 'prep' : 'round',
        seconds: Math.ceil(time > seconds ? time - seconds : time),
        done: [...done],
        result
      };
    },
    complete(task) {
      if (result || !Number.isInteger(task) || task < 0 || task >= taskCount || done.has(task)) return false;
      done.add(task);
      return true;
    },
    advance(delta, caught = false) {
      if (result) return;
      // Contact during the head start does not count.
      if (caught && time <= seconds && time > 0) {
        result = 'caught';
        return;
      }
      time = Math.max(0, time - Math.max(0, delta));
      if (time === 0) result = done.size === taskCount ? 'survived' : 'unfinished';
    }
  };
}
