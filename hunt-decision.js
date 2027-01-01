import {huntObjective} from './hunt-objectives.js';
import {huntRules} from './hunt-rules.js';

// Solo only. Pick the grip on first contact, so changing stance cannot
// turn a nearly complete slow hold into a fast, silent one.
const normalLid = Object.freeze({seconds: huntRules.lidSeconds, radius: huntRules.lidNoise});
const gentleLid = Object.freeze({seconds: 3.2, radius: 3});
export function soloLid(quiet) {
  return quiet ? gentleLid : normalLid;
}

// The cost of stepping away in Solo is reopening the noisy lid, not a new
// puzzle. Keep the existing sequence rules; do not carry input across attempts.
// Rooms still use their server's seed and confirmation, never this local memo.
const stations = new WeakMap();
export function soloPanelObjective(hunt, index, random = Math.random) {
  let cache = stations.get(hunt);
  if (!cache) stations.set(hunt, cache = []);
  return cache[index] ??= huntObjective(Math.floor(random() * 6), 0, false);
}

// Act on a fresh direction press; a key held before the panel opened must
// not throw the player out. Digits retain priority for the puzzle on remaps.
// Let the same event bubble to the game's normal movement handler.
export function leaveRepairOnMovement(event, binding) {
  return !event.repeat && !event.isComposing && !event.metaKey && !event.altKey &&
    !event.ctrlKey && !/^[1-3]$/.test(event.key) &&
    ['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowLeft','ArrowDown','ArrowRight'].includes(binding);
}

export function repairExitText(language, round, index, room) {
  const en = language === 'en';
  const game = room?.game;
  // Only the lid is shared. Never promise a partner, switch progress or that
  // the monitor saw/heard anything. Old or lagging snapshots make no promise.
  if (round !== null && game?.phase === 'round' && game.role === 'student' &&
      game.round === round && game.openLids?.includes(index)) {
    return en ? 'Step away · lid stays open' : 'Отойти · крышка останется открытой';
  }
  return en ? 'Step away' : 'Отойти';
}

// Both classic shared lids and stepped stations are server-owned. A
// partner's successful opening wins over a negative ACK from a racing press.
export function huntLidResult(game, attempt, now) {
  const {round, task} = attempt;
  if (game?.round !== round || game.phase !== 'round' || game.role !== 'student' ||
      game.myFall || game.myCover || game.done?.includes(task)) return 'cancel';
  if (game.openLids?.includes(task) && (!game.huntSteps || game.huntSteps.states?.[task])) return 'open';
  return attempt.rejected || now >= attempt.until ? 'rejected' : 'waiting';
}
