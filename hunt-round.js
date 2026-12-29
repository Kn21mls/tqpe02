import {huntRules} from './hunt-rules.js';

// Solo round: the head start, then the round clock. Meeting the panel quota ends the round at once
// («Свет включён»); running out of time or being caught gives it to the Hall Monitor.
export function createHuntRound({
  taskCount, quota = taskCount, seconds = huntRules.roundSeconds, headStart = huntRules.prepSeconds
}) {
  const done = new Set();
  let time = headStart + seconds;
  let result = '';
  return {
    get state() {
      return {
        phase: result ? 'finished' : time > seconds ? 'prep' : 'round',
        seconds: Math.ceil(time > seconds ? time - seconds : time),
        done: [...done],
        quota,
        result,
        elapsed: Math.max(0, seconds - time)
      };
    },
    complete(task) {
      if (result || time > seconds || !Number.isInteger(task) || task < 0 || task >= taskCount || done.has(task)) return false;
      done.add(task);
      if (done.size >= quota) result = 'survived';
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
      if (time === 0) result = 'unfinished';
    }
  };
}
