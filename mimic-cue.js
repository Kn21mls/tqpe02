import {emoteIds} from './student.js';

export const mimicDurationMs = 2400;
export const mimicDelayMs = 45000;
export const mimicChance = .12;
export const mimicHopMs = 680;
export const mimicHopHeight = .36;
export const mimicWalkMeters = .42;
export const mimicActions = Object.freeze(['hop', 'walk', 'crouch', 'turn-left', 'turn-right']);
// Game camera forward is local -Z. No source path ever appears in this calculation.
export const mimicWalkOffset = yaw => [-Math.sin(yaw) * mimicWalkMeters, -Math.cos(yaw) * mimicWalkMeters];
export const mimicEmote = value => emoteIds.includes(value);

// A replay contains only server-authored anchor, appearance and a catalog ID.
// Strip anything else: names, IDs, chat, raw input, mic, and source poses.
export function readMimicCue(value, time) {
  const replay = mimicActions.includes(value?.action) && value.emote === undefined ? {action: value.action}
    : value?.action === undefined && mimicEmote(value?.emote) ? {emote: value.emote} : null;
  if (!value || typeof value !== 'object' || !Array.isArray(value.pose) || value.pose.length !== 4 ||
      !value.pose.every(v => Number.isFinite(v) && Math.abs(v) <= 1000) ||
      Math.abs(value.pose[3]) > Math.PI + .001 || !Number.isInteger(value.appearance) ||
      value.appearance < 0 || value.appearance >= 12 || !replay ||
      !Number.isFinite(time) || !Number.isFinite(value.until) ||
      value.until <= time || value.until - time > mimicDurationMs) return null;
  return {pose: value.pose.slice(), appearance: value.appearance, ...replay, until: value.until};
}
