import {Vector3} from 'three';
import {mimicChance, mimicDelayMs, mimicDurationMs, mimicEmote} from './mimic-cue.js';
import {poseAirborne, poseDown} from './room-snapshots.js';

export function createLobbyMimic({arena, hit, visible, covered, random = Math.random}) {
  const eye = new Vector3(), other = new Vector3(), target = new Vector3(), probe = new Vector3();
  const up = new Vector3(0, 1, 0), down = new Vector3(0, -1, 0);
  // Ephemeral and scoped to this waiting phase; never serialized with session state.
  const samples = new WeakMap();
  const sides = [-1, 1].flatMap(s => [new Vector3(s, 0, 0), new Vector3(0, 0, s)]);

  function eligible(game, player, inAir = false) {
    return Boolean(player?.socket && player.pose?.length === 4 && player.pose.every(Number.isFinite) &&
      !(player.body & poseDown) && (inAir || !(player.body & poseAirborne)) &&
      !game.caught.has(player.id) && !game.fallen?.has(player.id) && !covered(game, player.id));
  }

  function eyePoint(buffer, pose) {
    buffer.fromArray(pose).y += 1.32;
    return buffer;
  }

  function inView(pose, point, min, max, minDot, maxDot = 1) {
    const x = point.x - pose[0], z = point.z - pose[2];
    const range = Math.hypot(x, z);
    if (range < min || range > max || Math.abs(point.y - pose[1]) > .55) return false;
    const dot = -(x * Math.sin(pose[3]) + z * Math.cos(pose[3])) / range;
    return dot >= minDot && dot <= maxDot;
  }

  function anchor(room, observer, hop) {
    const pose = observer.pose;
    const options = [];
    // Only use surveyed walkable arena nodes. No off-map or unmapped fallback.
    for (const {position} of arena.nodes) {
      if (!inView(pose, position, 3.2, 7, .68, .88)) continue;
      options.push(position);
    }
    options.sort((a, b) => a.distanceToSquared(eye) - b.distanceToSquared(eye));
    for (const node of options.slice(0, 24)) {
      if ([...room.players.values()].some(peer => peer.socket && peer.pose &&
          Math.abs(peer.pose[1] - node.y) < .7 && Math.hypot(peer.pose[0] - node.x, peer.pose[2] - node.z) < 1.2)) continue;
      if (!visible(room.game, eye, target.copy(node).addScaledVector(up, 1.32))) continue;
      if (hit(probe.copy(node).addScaledVector(up, .05), up, hop ? 2.18 : 1.72) ||
          [.28, 1.1].some(height => sides.some(direction =>
            hit(probe.copy(node).addScaledVector(up, height), direction, .30)))) continue;
      return node;
    }
    return null;
  }

  function active(room, time) {
    const {game} = room;
    const current = game.mimicTrial?.cue;
    if (!current) return null;
    const witness = room.players.get(current.witness), source = room.players.get(current.source);
    const replay = current.payload.pose;
    if (game.phase !== 'wait' || time >= current.payload.until ||
        !eligible(game, witness) || !eligible(game, source) ||
        Math.abs(witness.pose[1] - source.pose[1]) > .55 ||
        Math.hypot(witness.pose[0] - source.pose[0], witness.pose[2] - source.pose[2]) > 10 ||
        Math.abs(witness.pose[1] - replay[1]) > .65 ||
        Math.hypot(witness.pose[0] - replay[0], witness.pose[2] - replay[2]) > 8 ||
        !visible(game, eyePoint(eye, witness.pose), eyePoint(other, source.pose)) ||
        !visible(game, eye, eyePoint(target, replay))) {
      game.mimicTrial.cue = null;
      return null;
    }
    return current;
  }

  function witnessesFor(room, source) {
    return [...room.players.values()].filter(peer => peer.id !== source.id && eligible(room.game, peer) &&
      inView(peer.pose, probe.fromArray(source.pose), 1.2, 8, .42) &&
      visible(room.game, eyePoint(eye, peer.pose), eyePoint(other, source.pose)));
  }

  function maybeReplay(room, source, witnesses, replay, time) {
    const trial = room.game.mimicTrial;
    if (trial.rolled || !witnesses.length) return;
    // Same single chance per room; adding a clip type does not add another roll.
    trial.rolled = true;
    if (random() >= mimicChance) return;
    for (const witness of witnesses) {
      eyePoint(eye, witness.pose);
      const placement = anchor(room, witness, replay.action === 'hop');
      if (!placement) continue;
      const yaw = Math.atan2(Math.sin(source.pose[3]), Math.cos(source.pose[3]));
      const appearance = (Number.parseInt(source.id.slice(0, 2), 16) || 0) % 12;
      trial.cue = {witness: witness.id, source: source.id, payload: {
        pose: [...placement.toArray(), yaw], appearance, ...replay, until: time + mimicDurationMs,
      }};
      return;
    }
  }

  function observeHops(room, time) {
    const {game} = room, trial = game.mimicTrial;
    if (game.phase !== 'wait' || !trial || trial.rolled || time - trial.opened < mimicDelayMs) return;
    let tracks = samples.get(trial);
    if (!tracks) samples.set(trial, tracks = new Map());
    for (const id of tracks.keys()) if (!room.players.has(id)) tracks.delete(id);
    for (const player of room.players.values()) {
      if (!eligible(game, player, true) || !Number.isFinite(player.poseAt)) {
        tracks.delete(player.id);
        continue;
      }
      const previous = tracks.get(player.id);
      if (previous?.at === player.poseAt) continue;
      const [x, y, z] = player.pose;
      const air = Boolean(player.body & poseAirborne);
      const current = {at: player.poseAt, x, y, z, air, hop: null};
      tracks.set(player.id, current);
      if (!previous || current.at <= previous.at || current.at - previous.at > 350) continue;
      if (air && !previous.air) {
        // Establish takeoff against actual floor, not just the client's airborne bit.
        const floor = hit(probe.set(previous.x, previous.y + .12, previous.z), down, .26);
        if (!floor?.point || Math.abs(floor.point.y - previous.y) > .10) continue;
        const witnessIds = witnessesFor(room, player).map(peer => peer.id);
        if (witnessIds.length) current.hop = {...previous, witnessIds, maxRise: y - previous.y};
      } else if (previous.hop) {
        const hop = previous.hop;
        const duration = current.at - hop.at;
        const drift = Math.hypot(x - hop.x, z - hop.z);
        if (duration > 950 || drift > 1.6 || y - hop.y > .95 || y - hop.y < -.17) continue;
        const seen = witnessesFor(room, player).filter(peer => hop.witnessIds.includes(peer.id));
        if (!seen.length) continue;
        if (air) {
          current.hop = {...hop, maxRise: Math.max(hop.maxRise, y - hop.y), witnessIds: seen.map(peer => peer.id)};
        } else if (duration >= 240 && hop.maxRise >= .19) {
          const floor = hit(probe.set(x, y + .12, z), down, .26);
          if (floor?.point && Math.abs(floor.point.y - y) <= .10) {
            maybeReplay(room, player, seen, {action: 'hop'}, time);
            if (trial.rolled) break;
          }
        }
      }
    }
  }

  return {
    tick(room, time) {
      if (room.game.phase === 'wait') room.game.mimicTrial ??= {opened: time, rolled: false, cue: null};
      active(room, time);
      observeHops(room, time);
    },
    observe(room, source, emote, time) {
      const {game} = room, trial = game.mimicTrial;
      if (game.phase !== 'wait' || !trial || trial.rolled || time - trial.opened < mimicDelayMs ||
          !mimicEmote(emote) || !eligible(game, source)) return;
      maybeReplay(room, source, witnessesFor(room, source), {emote}, time);
    },
    view(room, self, time) {
      if (room.game.mimicTrial?.cue?.witness !== self.id) return null;
      return active(room, time)?.payload ?? null;
    },
  };
}
