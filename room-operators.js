import {createOperatorsRound, operatorsRules} from './operators-round.js';

// Private rooms only. Clips are requested separately from compact snapshots.
// Supply map collision and a trusted accepted-pose-to-lens mapper when wiring it.
export function createOperatorsRoomRules({visible, cameraPose, school, operatorsAssignment = false, manifest}) {
  if (typeof visible !== 'function' || typeof cameraPose !== 'function') {
    throw new TypeError('Operators requires explicit visibility and lens rules');
  }

  const rounds = new WeakMap();
  const pullAfter = new WeakMap();
  const make = (room, team, at, archive) => createOperatorsRound(team, at, {
    assignment:room.game.operatorsWave4 ? {v:1, manifest, round:room.game.round, seed:room.game.shotSeed} : null,
    findWitness: school?.findWitness && ((camera, subject) => school.findWitness(room, camera, subject)),
    visible: (from, to) => visible(from, to, room), doors: school?.doors && (() => school.doors(room)), archive,
  });
  const refresh = (room, at) => {
    const round = rounds.get(room);
    if (!round) return null;
    for (const member of room.players.values()) {
      if (!member.socket || !member.pose || at - member.poseAt > 500) continue;
      const lens = cameraPose(member.pose, member.body, member.id, member.cameraPitch);
      if (lens) round.pose(member.id, lens, at, member.poseAt, school && [member.pose[1], member.body ?? 0]);
    }
    round.tick(at);
    room.game.phase = round.phase === 'review' ? 'final' : round.phase;
    return round;
  };

  return {
    operatorsAssignment,
    capacity: operatorsRules.maxPlayers, cameraPitch: !!school, privateOnly: true,
    create: () => ({phase: 'wait', round: 0, members: []}),
    ...(school && {acceptPose: school.acceptPose, poseAccepted: school.poseAccepted}),
    checkpointGame(room) {
      const round = rounds.get(room);
      return round ? {...room.game, operatorsArchive:round.checkpoint()} : room.game;
    },
    restoreGame(room, at) {
      const {operatorsArchive, ...game} = room.game;
      if (game.phase === 'wait') return !operatorsArchive;
      if (game.operatorsWave4 && (!operatorsAssignment || !Number.isSafeInteger(game.shotSeed) ||
          operatorsArchive?.assignment?.round !== game.round)) return false;
      if (!operatorsArchive || !Number.isFinite(game.startedAt) || at < operatorsArchive.time ||
          !Number.isSafeInteger(game.round) || !Array.isArray(game.members) ||
          (game.phase === 'final') !== (operatorsArchive.phase === 'review') ||
          !game.members.some(id => room.players.has(id))) return false;
      try { rounds.set(room, make(room, game.members, game.startedAt, operatorsArchive)); }
      catch (error) { if (error instanceof TypeError) return false; throw error; }
      // Serialized clips stay out of recurring snapshots.
      room.game = game;
      // A stored accepted pose must not be fresh when a disconnected player
      // returns before delivering a new sample.
      for (const player of room.players.values()) player.poseAt = -Infinity;
      rounds.get(room).tick(at);
      room.game.phase = rounds.get(room).phase === 'review' ? 'final' : 'filming';
      return true;
    },
    rejoinAllowed: ({game}, options, player) => !game.operatorsWave4 ||
      (options.operatorsAssignment === true && game.members.includes(player?.id)),
    joinAllowed: ({game, players}) => game.phase === 'wait' && players.size < operatorsRules.maxPlayers,
    command(room, player, message, at) {
      if (room.game.operatorsWave4 && message.round !== room.game.round) return false;
      if (typeof message.type === 'string' && message.type.startsWith('operators-') &&
          message.round !== undefined && message.round !== room.game.round) return false;
      if (message.type === 'start' || message.type === 'operators-rematch') {
        const rematch = message.type === 'operators-rematch';
        if (room.game.phase !== (rematch ? 'final' : 'wait') || room.owner !== player.id ||
            (rematch && message.round !== room.game.round)) return false;
        const members = [...room.players.values()].filter(record => record.socket).map(record => record.id);
        if (members.length < operatorsRules.minPlayers || members.length > operatorsRules.maxPlayers) return false;
        if (rematch) {
          for (const record of room.players.values()) {
            pullAfter.delete(record);
            record.pose = null;
            record.poseAt = -Infinity;
            record.cameraPitch = undefined;
          }
          school?.rematch?.(room);
        }
        const optIn = operatorsAssignment && members.every(id => room.players.get(id).operatorsAssignment === true);
        const round = room.game.round + 1;
        const seed = room.game.shotSeed == null ? Math.floor(at) % 65536 : (room.game.shotSeed + 1) % 65536;
        room.game = {...room.game, phase:'filming', round, members, startedAt:at,
          ...(optIn && {operatorsWave4:true, shotSeed:seed})};
        rounds.set(room, make(room, [player.id, ...members.filter(id => id !== player.id)], at));
        return true;
      }
      if (school && message.type === 'emote') {
        const record = school.emote?.(room, player, message, at);
        if (!record) return false;
        refresh(room, at)?.signal('comedy', record.position, at, record.animation);
        room.broadcast({type:'event', action:'emote', from:player.id, emote:record.animation.emote});
        return true;
      }
      if (school && message.type === 'door') {
        if (!school.door(room, player, message, at)) return false;
        rounds.get(room)?.captureDoors(at);
        const position = school.doorEvent?.(message.key);
        if (position) refresh(room, at)?.signal('door', position, at);
        return true;
      }
      const round = refresh(room, at);
      if (!round || !room.game.members.includes(player.id)) return false;
      if (message.type === 'operators-review') {
        if (room.owner !== player.id || !round.finish(at)) return false;
        room.game.phase = 'final';
        return true;
      }
      if (message.type === 'operators-clip') {
        if (at < (pullAfter.get(player) ?? 0)) return false;
        const clip = round.clip(player.id, message.clip);
        if (!clip) return false;
        pullAfter.set(player, at + 1000);
        round.reviewRequest(player.id, message.clip);
        room.broadcast({type: 'event', action: 'operators-clip', round: room.game.round, clip},
          member => member.id === player.id);
        return true;
      }
      const action = typeof message.type === 'string' && message.type.startsWith('operators-')
        ? message.type.slice('operators-'.length) : null;
      const playback = action === 'play' || action === 'highlight' || action === 'duet';
      const accepted = !!action && round.command(player.id, action, at, playback ? message.clip : message.target);
      // A final room normally ticks at 2 Hz. Send the playback anchor at the next tick
      // so that even a short take starts at the same moment for both viewers.
      if (accepted && playback) room.nextLobbySnapshot = 0;
      return accepted;
    },
    tick: refresh,
    disconnected(room, player, at) { rounds.get(room)?.disconnect(player.id, at); },
    snapshot: ({game}) => ({phase: school && game.phase === 'filming' ? 'round' : game.phase, round: game.round, caught: []}),
    snapshotFor(room, player, snapshot, at) {
      const view = rounds.get(room)?.snapshot(player.id);
      const state = school?.snapshot(room, player, at);
      if (!view) return state ? {...snapshot, game: {...snapshot.game, ...state}} : snapshot;
      return {
        ...snapshot,
        ...(view.phase === 'review' ? {players: snapshot.players.map(({id, name}) => ({id, name, pose: null}))} : {}),
        game: {...snapshot.game, ...state, operators: view},
      };
    },
    // Never expose this method to room command dispatch.
    signal(room, kind, position, at, actor) { return refresh(room, at)?.signal(kind, position, at, undefined, actor) ?? false; },
  };
}
