const minimumDelay = 65;
const maximumDelay = 155;
const recoveryGap = 250;
const historyLimit = 12;

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

// Server and browser clocks have unrelated origins. Estimate their offset with
// the quickest recent delivery and reserve more playback time when arrivals bunch up.
export function createSnapshotClock() {
  let offset, newest, lastArrival, lastFrame, cursor;
  let jitter = 0;
  return {
    receive(serverTime, arrival) {
      if (serverTime <= newest) return false;
      if (lastArrival == null || arrival - lastArrival > recoveryGap * 3) {
        offset = arrival - serverTime;
        cursor = serverTime;
        lastFrame = arrival;
        jitter = 0;
      } else {
        const elapsed = Math.max(0, arrival - lastArrival);
        const measuredOffset = arrival - serverTime;
        offset = Math.min(measuredOffset, offset + elapsed * .003);
        jitter = Math.max(measuredOffset - offset, jitter * Math.exp(-elapsed / 650));
      }
      newest = serverTime;
      lastArrival = arrival;
      return true;
    },
    at(time) {
      if (newest == null) return null;
      const delay = clamp(minimumDelay + 1.8 * jitter, minimumDelay, maximumDelay);
      const desired = Math.min(newest, time - offset - delay);
      const elapsed = Math.max(0, time - lastFrame);
      lastFrame = time;
      if (elapsed > recoveryGap) cursor = Math.max(cursor, desired);
      else cursor = Math.min(newest, cursor + clamp(desired - cursor, elapsed * .6, elapsed * 1.25));
      return cursor;
    }
  };
}

export function createPoseTrack() {
  const frames = [];
  return {
    push(time, pose, body) {
      const last = frames.at(-1);
      if (last && time <= last.time) return false;
      const jump = !last || time - last.time > recoveryGap * 3
        || Math.hypot(pose[0] - last.pose[0], pose[1] - last.pose[1], pose[2] - last.pose[2]) > 4;
      if (jump) frames.length = 0;
      frames.push({time, pose, body});
      if (frames.length > historyLimit) frames.shift();
      return jump;
    },
    rebase(pose, body) {
      // An accepted discontinuity supersedes buffered poses, without inventing
      // a server timestamp or moving the common snapshot playback clock.
      const time = frames.at(-1)?.time;
      frames.length = 0;
      frames.push({time, pose: pose.slice(), body});
    },
    sample(time, out) {
      while (frames.length > 2 && frames[1].time <= time) frames.shift();
      const [first, next] = frames;
      if (!first) return;
      const mix = next ? clamp((time - first.time) / (next.time - first.time), 0, 1) : 0;
      const a = first.pose, b = next?.pose ?? a;
      for (let i = 0; i < 3; i++) out[i] = a[i] + (b[i] - a[i]) * mix;
      const angle = b[3] - a[3];
      out[3] = a[3] + Math.atan2(Math.sin(angle), Math.cos(angle)) * mix;
      return next && mix === 1 ? next.body : first.body;
    }
  };
}
