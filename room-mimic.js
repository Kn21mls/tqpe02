import {Vector3} from 'three';
import {mimicChance, mimicDelayMs, mimicDurationMs, mimicEmote, mimicWalkMeters, mimicWalkOffset} from './mimic-cue.js';
import {poseAirborne, poseCrouched, poseDown} from './room-snapshots.js';

export function createLobbyMimic({arena, hit, visible, covered, random = Math.random, phase = 'wait', emotesOnly = false, rememberedRoll, rememberRoll}) {
  const eye = new Vector3(), other = new Vector3(), target = new Vector3(), probe = new Vector3();
  const travel = new Vector3(), endpoint = new Vector3();
  const up = new Vector3(0, 1, 0), down = new Vector3(0, -1, 0);
  // Short pose accumulators; Operators also keeps its live cue out of checkpoints.
  const samples = new WeakMap();
  const trials = new WeakMap(); // Never persisted; new game objects start a new trial.
  const trialFor = game => phase==='wait' ? game.mimicTrial : trials.get(game);
  const sides = [-1, 1].flatMap(s => [new Vector3(s, 0, 0), new Vector3(0, 0, s)]);

  function eligible(game, player, inAir = false, time) {
    return Boolean(player?.socket && player.pose?.length === 4 && player.pose.every(Number.isFinite) &&
      !(player.body & poseDown) && (inAir || !(player.body & poseAirborne)) &&
      (!emotesOnly || (Number.isFinite(player.poseAt) && time-player.poseAt<=350)) &&
      !game.caught?.has(player.id) && !game.fallen?.has(player.id) && !covered(game, player.id));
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

  const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
  const fictionalYaw = (observer, node) => Math.atan2(node.x - observer.pose[0], node.z - observer.pose[2]);

  function pathClear(room, eye, node, yaw) {
    const [dx, dz] = mimicWalkOffset(yaw);
    const length = Math.hypot(dx, dz);
    travel.set(dx / length, 0, dz / length);
    endpoint.set(node.x + dx, node.y, node.z + dz);
    const floor = hit(probe.copy(endpoint).addScaledVector(up, .12), down, .26);
    if (!floor?.point || Math.abs(floor.point.y - endpoint.y) > .10 ||
        hit(probe.copy(endpoint).addScaledVector(up, .04), up, 1.72) ||
        !visible(room.game, eye, target.copy(endpoint).addScaledVector(up, 1.32))) return false;
    for (const offset of [-.27, 0, .27]) {
      for (const height of [.12, .65, 1.32]) {
        probe.set(node.x - travel.z * offset, node.y + height, node.z + travel.x * offset);
        if (hit(probe, travel, length + .28)) return false;
      }
    }
    return visible(room.game, probe.copy(node).addScaledVector(up, .65), target.copy(endpoint).addScaledVector(up, .65));
  }

  function anchor(room, observer, action, time) {
    const pose = observer.pose;
    const options = [];
    // Only use surveyed walkable arena nodes. No off-map or unmapped fallback.
    for (const {position} of arena.nodes) {
      if (!inView(pose, position, 3.2, 7, .68, .88)) continue;
      options.push(position);
    }
    options.sort((a, b) => a.distanceToSquared(eye) - b.distanceToSquared(eye));
    for (const node of options.slice(0, 24)) {
      // Do not let an unseen body become an occupancy side channel for this cue.
      // The actor is visual-only, so hidden bodies are not collision blockers.
      if ([...room.players.values()].some(peer => eligible(room.game, peer, true, time) &&
          Math.abs(peer.pose[1] - node.y) < .7 && Math.hypot(peer.pose[0] - node.x, peer.pose[2] - node.z) < 1.2 &&
          visible(room.game, eye, eyePoint(other, peer.pose)))) continue;
      if (!visible(room.game, eye, target.copy(node).addScaledVector(up, 1.32))) continue;
      if (hit(probe.copy(node).addScaledVector(up, .05), up, action === 'hop' ? 2.18 : 1.72) ||
          [.28, 1.1].some(height => sides.some(direction =>
            hit(probe.copy(node).addScaledVector(up, height), direction, .30)))) continue;
      if (action === 'walk' && !pathClear(room, eye, node, fictionalYaw(observer, node))) continue;
      return node;
    }
    return null;
  }

  function active(room, time) {
    const {game} = room;
    const current = trialFor(game)?.cue;
    if (!current) return null;
    const witness = room.players.get(current.witness), source = room.players.get(current.source);
    const replay = current.payload.pose;
    // Near approach ends the illusion before the visual-only actor can be touched.
    // This uses only the witness and fictional anchor, never a hidden third actor.
    const witnessDistance = witness?.pose ? Math.hypot(witness.pose[0] - replay[0], witness.pose[2] - replay[2]) : Infinity;
    if (game.phase !== phase || time >= current.payload.until ||
        !eligible(game, witness, false, time) || !eligible(game, source, false, time) ||
        Math.abs(witness.pose[1] - source.pose[1]) > .55 ||
        Math.hypot(witness.pose[0] - source.pose[0], witness.pose[2] - source.pose[2]) > 10 ||
        Math.abs(witness.pose[1] - replay[1]) > .65 ||
        witnessDistance > 8 || witnessDistance < (current.payload.action === 'walk' ? 1.2 + mimicWalkMeters : 1.2) ||
        !visible(game, eyePoint(eye, witness.pose), eyePoint(other, source.pose)) ||
        !visible(game, eye, eyePoint(target, replay)) ||
        (current.payload.action === 'walk' && !pathClear(room, eye, other.fromArray(replay), replay[3]))) {
      trialFor(game).cue = null;
      room.lobbyDirty = true;
      return null;
    }
    return current;
  }

  function witnessesFor(room, source, time) {
    return [...room.players.values()].filter(peer => peer.id !== source.id && eligible(room.game, peer, false, time) &&
      inView(peer.pose, probe.fromArray(source.pose), 1.2, 8, .42) &&
      visible(room.game, eyePoint(eye, peer.pose), eyePoint(other, source.pose)));
  }

  function maybeReplay(room, source, witnesses, replay, time) {
    const trial = trialFor(room.game);
    if (trial.rolled || !witnesses.length) return;
    // Same single chance per room; adding a clip type does not add another roll.
    trial.rolled = true;
    rememberRoll?.(room.game);
    if (random() >= mimicChance) return;
    for (const witness of witnesses) {
      eyePoint(eye, witness.pose);
      const placement = anchor(room, witness, replay.action, time);
      if (!placement) continue;
      const yaw = emotesOnly || (replay.action && replay.action !== 'hop') ? fictionalYaw(witness, placement) : wrap(source.pose[3]);
      // Choose a fictional appearance from the surveyed anchor, not a real player ID.
      const seed = placement.toArray().reduce((hash, value) =>
        Math.imul(hash ^ Math.round(value * 10), 16777619), 2166136261) >>> 0;
      const appearance = seed % 12;
      trial.cue = {witness: witness.id, source: source.id, payload: {
        pose: [...placement.toArray(), yaw], appearance, ...replay, until: time + mimicDurationMs,
      }};
      room.lobbyDirty = true;
      return;
    }
  }

  // Keep only a short accumulator, never a series of player positions.
  function observeGround(room, player, current, previous, time) {
    if (current.air || previous.air || previous.hop || Math.abs(current.y - previous.y) > .10) return;
    const dt = current.at - previous.at;
    const step = Math.hypot(current.x - previous.x, current.z - previous.z);
    const turn = wrap(current.yaw - previous.yaw);
    const kind = current.crouched && step < .12 ? 'crouch'
      : !current.crouched && step >= .025 && step <= .63 && step / dt >= .001 && step / dt <= .0045 && Math.abs(turn) < .35 ? 'walk'
      : !current.crouched && step < .085 && Math.abs(turn) >= .055 && Math.abs(turn) <= .8
        ? (turn > 0 ? 'turn-left' : 'turn-right') : null;
    if (!kind) return;
    const old = previous.gesture?.kind === kind && current.at - previous.gesture.started <= 900 ? previous.gesture : null;
    const witnesses = witnessesFor(room, player, time).filter(peer => !old || old.witnessIds.includes(peer.id));
    if (!witnesses.length) return;
    const gesture = {kind, started: old?.started ?? previous.at, count: (old?.count ?? 0) + 1,
      amount: (old?.amount ?? 0) + (kind === 'walk' ? step : Math.abs(turn)),
      witnessIds: witnesses.map(peer => peer.id)};
    current.gesture = gesture;
    if (gesture.count < 3 || current.at - gesture.started < 300 ||
        gesture.amount < (kind === 'walk' ? .63 : kind === 'crouch' ? 0 : .90)) return;
    const floor = hit(probe.set(current.x, current.y + .12, current.z), down, .26);
    if (floor?.point && Math.abs(floor.point.y - current.y) <= .10) {
      maybeReplay(room, player, witnesses, {action: kind}, time);
    }
  }

  function observeMoves(room, time) {
    const {game} = room, trial = trialFor(game);
    if (game.phase !== phase || !trial || trial.rolled || time - trial.opened < mimicDelayMs) return;
    let tracks = samples.get(trial);
    if (!tracks) samples.set(trial, tracks = new Map());
    for (const id of tracks.keys()) if (!room.players.has(id)) tracks.delete(id);
    for (const player of room.players.values()) {
      if (!eligible(game, player, true, time) || !Number.isFinite(player.poseAt)) {
        tracks.delete(player.id);
        continue;
      }
      const previous = tracks.get(player.id);
      if (previous?.at === player.poseAt) continue;
      const [x, y, z, yaw] = player.pose;
      const air = Boolean(player.body & poseAirborne);
      const current = {at: player.poseAt, x, y, z, yaw, air, crouched: Boolean(player.body & poseCrouched), hop: null, gesture: null};
      tracks.set(player.id, current);
      if (!previous || current.at <= previous.at || current.at - previous.at > 350) continue;
      observeGround(room, player, current, previous, time);
      if (trial.rolled) break;
      if (air && !previous.air) {
        // Establish takeoff against actual floor, not just the client's airborne bit.
        const floor = hit(probe.set(previous.x, previous.y + .12, previous.z), down, .26);
        if (!floor?.point || Math.abs(floor.point.y - previous.y) > .10) continue;
        const witnessIds = witnessesFor(room, player, time).map(peer => peer.id);
        if (witnessIds.length) current.hop = {...previous, witnessIds, maxRise: y - previous.y};
      } else if (previous.hop) {
        const hop = previous.hop;
        const duration = current.at - hop.at;
        const drift = Math.hypot(x - hop.x, z - hop.z);
        if (duration > 950 || drift > 1.6 || y - hop.y > .95 || y - hop.y < -.17) continue;
        const seen = witnessesFor(room, player, time).filter(peer => hop.witnessIds.includes(peer.id));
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
      const game=room.game;
      if (game.phase === phase && !trialFor(game)) {
        const trial={opened:time,rolled:rememberedRoll?.(game)===true,cue:null};
        if (phase==='wait') game.mimicTrial=trial;
        else trials.set(game,trial);
      }
      active(room, time);
      if (!emotesOnly) observeMoves(room, time);
    },
    observe(room, source, emote, time) {
      const {game} = room, trial = trialFor(game);
      if (game.phase !== phase || !trial || trial.rolled || time - trial.opened < mimicDelayMs ||
          !mimicEmote(emote) || !eligible(game, source, false, time)) return;
      maybeReplay(room, source, witnessesFor(room, source, time), {emote}, time);
    },
    view(room, self, time) {
      if (!self || trialFor(room.game)?.cue?.witness !== self.id) return null;
      return active(room, time)?.payload ?? null;
    },
  };
}
