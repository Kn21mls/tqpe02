import {poseAirborne, poseDown} from './room-snapshots.js';

const isVector = (v, length) => Array.isArray(v) && v.length === length && v.every(Number.isFinite);
const reach = 1.45;
const facing = .5;

export function parseShoveFall(data) {
  if (!data || !Number.isFinite(data.at) || data.at < 0 || !isVector(data.feet, 3) ||
      !Number.isFinite(data.yaw) || !isVector(data.impulse, 3) || Math.hypot(...data.impulse) > 10) return null;
  return {at: data.at, feet: data.feet.slice(), yaw: data.yaw, impulse: data.impulse.slice()};
}

// The server's private candidate ids never introduce a position into this
// view. Recheck current accepted poses, cones and local walls before showing a
// prompt. The command still has to pass the actual room authority.
export function aimedShoveTarget({mode, game, players, self, feet, yaw, clear}) {
  if (mode !== 'chaos' || game?.phase !== 'round' || game.shoveAvailable !== true ||
      !Array.isArray(game.shoveTargets) || !game.shoveTargets.length || !isVector(feet, 3) || !Number.isFinite(yaw)) return null;
  const own = players.find(player => player.id === self);
  if (!own?.team || own.body & (poseAirborne | poseDown)) return null;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  let best, score = -Infinity;
  for (const peer of players) {
    if (peer.id === self || !peer.team || own.team === peer.team || !game.shoveTargets.includes(peer.id) ||
        !isVector(peer.pose, 4) || peer.body & (poseAirborne | poseDown)) continue;
    const dx = peer.pose[0] - feet[0], dz = peer.pose[2] - feet[2], distance = Math.hypot(dx, dz);
    if (distance <= .01 || distance > reach || Math.abs(peer.pose[1] - feet[1]) > .55) continue;
    const dot = (dx * fx + dz * fz) / distance;
    const rank = dot + .03 * (1 - distance);
    if (dot < facing || rank <= score || !clear(feet, peer.pose)) continue;
    best = peer.id;
    score = rank;
  }
  return best ?? null;
}

// A self-triggered fall starts locally before its room acknowledgement. A
// rejected fall may finish locally; a confirmed fall must use the room's
// accepted stand, with the same retry/fallback as a shove.
export function createSelfFallRecovery() {
  const recovery = createShoveRecovery();
  let round, awaitingUntil = null;
  return {
    reset(nextRound) {
      if (round === nextRound) return;
      round = nextRound;
      awaitingUntil = null;
      recovery.reset(round);
    },
    sent(now) { awaitingUntil = now + 1500; },
    observe(game, serverTime, ownPlayer, adopt, rise) {
      this.reset(game.round);
      if (game.myFall) {
        const accepted = recovery.start({...game.myFall, impulse: [0, 0, 0]}, round, adopt);
        if (accepted) awaitingUntil = null;
        return accepted;
      }
      return recovery.reconcile(round, serverTime, game.myFall, ownPlayer, rise);
    },
    accept(pose, rise) { return recovery.accept(round, pose, rise); },
    request(now, spot, send) {
      if (recovery.down) {
        recovery.request(now, spot, send);
        return true;
      }
      if (awaitingUntil != null && now < awaitingUntil) return true;
      awaitingUntil = null;
      return false;
    },
  };
}

// The accepted shove can arrive as an event and again in our private
// snapshot. Persist its identity after rising so a repeated message cannot
// restart physics. Stand is requested, never predicted as accepted.
export function createShoveRecovery() {
  let round = null, seen = -Infinity, down, nextStand = 0, attempts = 0;
  return {
    reset(nextRound) {
      if (round === nextRound) return;
      round = nextRound; seen = -Infinity; down = null; nextStand = attempts = 0;
    },
    get down() { return Boolean(down); },
    start(data, currentRound, tumble) {
      if (currentRound !== round) return false;
      const fall = parseShoveFall(data);
      if (!fall || fall.at <= seen || !tumble(fall)) return false;
      seen = fall.at; down = fall; nextStand = attempts = 0;
      return true;
    },
    followCarry(data, currentRound, carried, follow) {
      if (!down || currentRound !== round) return false;
      const update = parseShoveFall(data);
      if (!update || update.at !== down.at) return false;
      if (!carried && !down.carried) return false;
      const moved = update.feet.some((value, index) => value !== down.feet[index]);
      if (moved || Boolean(down.carried) !== carried) {
        if (!follow(update.feet, carried)) return false;
        down.feet = update.feet;
        down.carried = carried;
        nextStand = attempts = 0;
      }
      return true;
    },
    request(now, spot, send) {
      if (!down || down.carried || now < nextStand || !spot) return false;
      const target = attempts % 2 === 0 ? [spot.x, spot.y, spot.z] : down.feet;
      const pose = [...target, spot.yaw];
      if (!isVector(pose, 4)) return false;
      nextStand = now + 650;
      if (!send('stand', {round, pose})) return false;
      attempts++;
      return true;
    },
    accept(currentRound, pose, rise) {
      if (!down || down.carried || round !== currentRound || !isVector(pose, 4)) return false;
      rise({x: pose[0], y: pose[1], z: pose[2], yaw: pose[3]});
      down = null;
      return true;
    },
    reconcile(currentRound, at, myShove, own, rise) {
      if (!down || myShove || !Number.isFinite(at) || at <= down.at || own?.body & poseDown) return false;
      return this.accept(currentRound, own?.pose, rise);
    },
  };
}


// Only a fresh server offer can produce an accept/decline. Candidate IDs
// permit sending requests, not moving a body; private partner state drives it.
export function carryChoice(game, action, target) {
  if (game?.phase !== 'round' || !Number.isSafeInteger(game.round)) return null;
  const {round} = game;
  if (action === 'cancel' && typeof game.carryPartner === 'string') return {round, action};
  if (action === 'offer' && Array.isArray(game.carryTargets) && game.carryTargets.includes(target) && typeof target === 'string') {
    return {round, action, target};
  }
  const offer = Array.isArray(game.carryOffers) && game.carryOffers.find(value => Number.isSafeInteger(value?.id) && typeof value.from === 'string');
  return offer && (action === 'accept' || action === 'decline') ? {round, action, offerId: offer.id} : null;
}
