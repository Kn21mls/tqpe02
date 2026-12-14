import {operatorsRules} from './operators-round.js';

const startTolerance = 180;
const maxFrameGap = 240;
const clockSlack = 48;
const eventLag = 130;
const cueGap = 280;
const maxEvents = 16;
const acceptedCue = {door: 'review-door', stunt: 'review-landing'};

// Playback colour, not captured audio. The only emitted data is a local synth
// key. Door and landing are the two accepted factual interactions with a
// corresponding aural cue; figures, emotes and anomaly scores stay silent.
export function createOperatorsReplayAudio() {
  let track;
  function clear() { track = undefined; }
  function observe(view, serverNow) {
    if (!view || !Number.isInteger(view.clip) || view.clip < 1 ||
        !Number.isFinite(view.at) || !Number.isFinite(serverNow) ||
        !Number.isFinite(view.offset ?? 0) || (view.offset ?? 0) < 0) {
      clear();
      return;
    }
    const offset = view.offset ?? 0;
    const signature = JSON.stringify([view.clip, view.at, view.by, offset, view.cut]);
    if (track?.signature === signature) return;
    track = {
      signature, clip: view.clip, offset, cut: view.cut, onTime: serverNow <= view.at,
      lastAt: undefined, lastStamp: undefined, lastCue: -Infinity, silentGap: false,
    };
  }
  function silence() {
    if (track) track.silentGap = true;
  }
  function advance(clip, position, stamp, audible = true) {
    if (!track || clip?.id !== track.clip || !Number.isFinite(position) ||
        !Number.isFinite(stamp) || !Number.isFinite(clip.duration) ||
        clip.duration < 500 || clip.duration > operatorsRules.clipMs ||
        track.offset > clip.duration || position < track.offset) return;
    const at = Math.min(position, clip.duration);
    const lastAt = track.lastAt;
    const first = lastAt === undefined;
    const gap = first ? 0 : stamp - track.lastStamp;
    if (!first && gap < 0) return;
    track.lastStamp = stamp;
    if (first || at > lastAt) track.lastAt = at;
    const skipped = track.silentGap;
    track.silentGap = !audible;
    if (!audible || skipped) return;
    const cue = kind => {
      track.lastCue = stamp;
      return kind;
    };
    if (first) {
      // The lead was observed before the server start. A late join or a late
      // clip download establishes a cursor without playing missed audio.
      if (track.onTime && track.cut !== 2 && at < clip.duration &&
          at - track.offset <= startTolerance) return cue('review-start');
      return;
    }
    const delta = at - lastAt;
    if (delta <= 0 || delta > maxFrameGap || gap > maxFrameGap || delta > gap + clockSlack) return;
    if (at === clip.duration) {
      // Cut 1 is the first half of one continuous duet, not a tape eject.
      if (track.cut !== 1 && stamp - track.lastCue >= cueGap) return cue('review-end');
      return;
    }
    if (stamp - track.lastCue < cueGap || !Array.isArray(clip.events)) return;
    let latest;
    for (let i = 0; i < Math.min(maxEvents, clip.events.length); i++) {
      const event = clip.events[i];
      if (event && Object.hasOwn(acceptedCue, event.kind) && Number.isFinite(event.at) &&
          event.at > lastAt && event.at <= at && at - event.at <= eventLag &&
          (!latest || event.at > latest.at)) latest = event;
    }
    if (latest) return cue(acceptedCue[latest.kind]);
  }
  return {advance, clear, observe, silence};
}
