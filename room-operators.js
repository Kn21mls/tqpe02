import {createOperatorsRound, operatorsRules} from './operators-round.js';

// An opt-in mode adapter for createRoomHub. No production room registration.
// Supply map collision and a trusted accepted-pose-to-lens mapper when wiring it.
export function createOperatorsRoomRules({visible, cameraPose, school}) {
  if (typeof visible !== 'function' || typeof cameraPose !== 'function') {
    throw new TypeError('Operators requires explicit visibility and lens rules');
  }

  const rounds = new WeakMap();
  const pullAfter = new WeakMap();
  const refresh = (room, at) => {
    const round = rounds.get(room);
    if (!round) return null;
    for (const member of room.players.values()) {
      if (!member.socket || !member.pose || at - member.poseAt > 500) continue;
      const lens = cameraPose(member.pose, member.body, member.id, member.cameraPitch);
      if (lens) round.pose(member.id, lens, at, member.poseAt);
    }
    round.tick(at);
    room.game.phase = round.phase === 'review' ? 'final' : round.phase;
    return round;
  };

  return {
    capacity: operatorsRules.maxPlayers, cameraPitch: !!school, privateOnly: true,
    create: () => ({phase: 'wait', round: 0, members: []}),
    ...(school && {acceptPose: school.acceptPose, poseAccepted: school.poseAccepted}),
    joinAllowed: ({game, players}) => game.phase === 'wait' && players.size < operatorsRules.maxPlayers,
    command(room, player, message, at) {
      if (message.type === 'start') {
        if (room.game.phase !== 'wait' || room.owner !== player.id) return false;
        const members = [...room.players.values()].filter(record => record.socket).map(record => record.id);
        if (members.length < operatorsRules.minPlayers || members.length > operatorsRules.maxPlayers) return false;
        rounds.set(room, createOperatorsRound([player.id, ...members.filter(id => id !== player.id)], at, {visible: (from, to) => visible(from, to, room), doors: school?.doors && (() => school.doors(room))}));
        room.game = {...room.game, phase: 'filming', round: room.game.round + 1, members, startedAt: at};
        return true;
      }
      if (school && message.type === 'door') {
        if (!school.door(room, player, message, at)) return false;
        rounds.get(room)?.captureDoors(at);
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
        room.broadcast({type: 'event', action: 'operators-clip', round: room.game.round, clip},
          member => member.id === player.id);
        return true;
      }
      const action = typeof message.type === 'string' && message.type.startsWith('operators-')
        ? message.type.slice('operators-'.length) : null;
      return !!action && round.command(player.id, action, at, action === 'play' ? message.clip : message.target);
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
    signal(room, kind, position, at) { return refresh(room, at)?.signal(kind, position, at) ?? false; },
  };
}
