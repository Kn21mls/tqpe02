import {Vector3} from 'three';

// A listening tell, not a continuously sampled position sensor.
const listenDelay = 2400, recovery = 18_000, answerLifetime = 2600;
const reachSquared = 7 ** 2, stillSquared = .55 ** 2;

export function seekWatcher(game, id) {
  return Boolean(game.seekSearch && (game.caught.has(id) || !game.roster.has(id)));
}

export function facingSeekTarget(pose, target, cosine) {
  const dx = target[0] - pose[0], dz = target[2] - pose[2];
  return -Math.sin(pose[3]) * dx - Math.cos(pose[3]) * dz >= Math.hypot(dx, dz) * cosine;
}

// No actor, range, direction, room or count is returned. The short preparation
// is a real opportunity to move out of earshot or expend a single quiet breath.
// All state is checkpoint-friendly; no continuation lives in an unmanaged timer.
export function createSeekSearch(school) {
  const ear = new Vector3(), source = new Vector3();
  function audible(game, origin, player) {
    if (!player?.socket || !player.pose || !game.ready.has(player.id) || game.caught.has(player.id) ||
        game.roster.get(player.id)?.role !== 'hider') return false;
    const entry = school.coverEntry(game, player.id);
    if (entry) source.copy(entry);
    else source.fromArray(player.pose);
    ear.fromArray(origin);
    if (Math.abs(source.y - ear.y) >= 1.2 || ear.distanceToSquared(source) > reachSquared) return false;
    ear.y += 1.2;
    source.y += 1;
    // Listen at an occupied cover's reachable mouth, never through its solid
    // back. Deliberately conservative: a sealed room does not make a sound.
    return school.bodyMotionClear(game, ear, source);
  }

  function canListen(game, player, time) {
    return game.hunter === player.id && player.socket && player.pose && game.ready.has(player.id) &&
      !game.fallen?.has(player.id) && time >= (game.seekNext ?? 0) && time + listenDelay < game.until;
  }
  function command(room, player, type, time) {
    const {game} = room;
    if (game.phase !== 'round' || time >= game.until || seekWatcher(game, player.id)) return false;
    if (type === 'seek-listen') {
      if (!canListen(game, player, time)) return false;
      const origin = player.pose.slice(0, 3);
      const heard = new Set();
      for (const target of room.players.values()) if (audible(game, origin, target)) heard.add(target.id);
      game.seekPulse = {origin, heard, start: time, ends: time + listenDelay, muted: new Map()};
      game.seekNext = time + recovery;
      return true;
    }
    const pulse = game.seekPulse;
    const cover = school.ownCover(game, player.id);
    if (type !== 'seek-hold' || !cover || !pulse?.heard?.has(player.id) || time >= pulse.ends ||
        player.seekBreathRound === game.round) return false;
    pulse.muted.set(player.id, cover);
    player.seekBreathRound = game.round;
    return true;
  }

  function interrupt(game, time) {
    game.seekPulse = {answer: 'moved', until: time + answerLifetime};
    game.seekNext = time + 4500;
  }
  function moved(game, player, pose, time) {
    const pulse = game.seekPulse;
    if (player.id === game.hunter && pulse?.origin &&
        ear.fromArray(pulse.origin).distanceToSquared(source.fromArray(pose)) > stillSquared) interrupt(game, time);
  }
  function forget(game, id) {
    const pulse = game.seekPulse;
    if (game.hunter === id) game.seekPulse = null;
    else {
      pulse?.heard?.delete(id);
      pulse?.muted?.delete(id);
    }
  }
  function tick(room, time) {
    const {game, players} = room;
    const pulse = game.seekPulse;
    if (!pulse) return;
    if (game.phase !== 'round') { game.seekPulse = null; return; }
    if (!pulse.origin) { if (time >= pulse.until) game.seekPulse = null; return; }
    if (!players.get(game.hunter)?.socket || game.fallen?.has(game.hunter)) return interrupt(game, time);
    if (time < pulse.ends) return;
    // A real decoy knock heard while listening can produce the same answer.
    let near = Boolean(pulse.knock);
    for (const id of pulse.heard) {
      if (pulse.muted.has(id) && pulse.muted.get(id) === school.ownCover(game, id)) continue;
      if (audible(game, pulse.origin, players.get(id))) { near = true; break; }
    }
    game.seekPulse = {answer: near ? 'sound' : 'quiet', until: time + answerLifetime};
  }
  function view(game, player, time, extra) {
    extra.seekSearch = true;
    if (game.phase !== 'round' || !game.ready.has(player.id) || seekWatcher(game, player.id)) return;
    const pulse = game.seekPulse;
    if (game.hunter === player.id) {
      if (pulse?.origin) extra.seekCue = 'listening';
      else if (pulse?.until > time) extra.seekCue = pulse.answer;
      if (canListen(game, player, time)) extra.seekListen = true;
      else if (game.seekNext > time && game.seekNext + listenDelay < game.until)
        extra.seekWait = Math.ceil((game.seekNext - time) / 1000);
    } else if (pulse?.heard?.has(player.id) && pulse.ends > time) {
      const cover = school.ownCover(game, player.id);
      if (cover && player.seekBreathRound !== game.round) extra.seekHold = true;
      extra.seekCue = cover && pulse.muted.get(player.id) === cover ? 'held' : 'warning';
    }
  }
  return {command, tick, view, moved, forget};
}
