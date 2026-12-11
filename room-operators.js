import {createOperatorsRound, operatorsRules, operatorsClipScoreLimit, operatorsSimulatedViews} from './operators-round.js';

const historyLimit=3;
function validHistory(entries, activeRound) {
  if (!Array.isArray(entries) || entries.length>historyLimit) return false;
  let previous=0;
  for (const entry of entries) {
    if (!entry || Object.keys(entry).length!==3 || !Number.isSafeInteger(entry.round) ||
        entry.round<=previous || entry.round>=activeRound ||
        !Number.isSafeInteger(entry.score) || entry.score<1 || entry.score>operatorsClipScoreLimit ||
        !Number.isSafeInteger(entry.simulatedViews) || entry.simulatedViews!==
          operatorsSimulatedViews(entry.score)) return false;
    previous=entry.round;
  }
  return true;
}

// An opt-in mode adapter for createRoomHub. No production room registration.
// Supply map collision and a trusted accepted-pose-to-lens mapper when wiring it.
export function createOperatorsRoomRules({visible, cameraPose, school, editorial, sessionHighlights = false}) {
  if (typeof visible !== 'function' || typeof cameraPose !== 'function') {
    throw new TypeError('Operators requires explicit visibility and lens rules');
  }

  const rounds = new WeakMap();
  const pullAfter = new WeakMap();
  const make = (room, team, at, archive, edition) => createOperatorsRound(team, at, {editorial,edition,
    visible: (from, to) => visible(from, to, room), doors: school?.doors && (() => school.doors(room)), archive,
    apparition:school?.mimic && ((id,stamp)=>school.mimic.view(room,room.players.get(id),stamp)),
    props:school?.furniture && (() => school.furniture.props(room)),
    propVisible:school?.furniture && ((camera,item) => school.furniture.visible(room,camera,item)),
  });
  const enterReview = (room,at) => {
    if (room.game.phase === 'final') return;
    room.game.phase = 'final';
    school?.furniture?.finish(room,at);
  };
  const refresh = (room, at) => {
    const round = rounds.get(room);
    if (!round) return null;
    for (const member of room.players.values()) {
      if (!member.socket || !member.pose || at - member.poseAt > 500) continue;
      const lens = cameraPose(member.pose, member.body, member.id, member.cameraPitch);
      if (lens) round.pose(member.id, lens, at, member.poseAt, school && [member.pose[1], member.body ?? 0]);
    }
    school?.furniture?.tick(room,at);
    school?.mimic?.tick(room,at);
    round.tick(at);
    if (round.phase === 'review') enterReview(room,at);
    else room.game.phase = round.phase;
    return round;
  };

  return {
    capacity: operatorsRules.maxPlayers, cameraPitch: !!school, privateOnly: true,
    create: () => ({phase: 'wait', round: 0, members: []}),
    ...(school && {acceptPose: school.acceptPose, poseAccepted: school.poseAccepted}),
    // No room command or client snapshot exposes personal progression inputs.
    metaprogressionResult(room, playerId) {
      if (room.game.phase !== 'final' || !Number.isSafeInteger(room.game.round) || room.game.round < 1) return null;
      const qualifiedClips = rounds.get(room)?.qualifiedClips(playerId) ?? 0;
      return qualifiedClips ? {round: room.game.round, qualifiedClips} : null;
    },
    checkpointGame(room) {
      const round = rounds.get(room);
      if (!round) return room.game;
      const game={...room.game,operatorsArchive:round.checkpoint()};
      if (school?.furniture) {
        delete game.items;
        game.operatorsFurniture=school.furniture.checkpoint(room.game);
      }
      return game;
    },
    restoreGame(room, at) {
      const {operatorsArchive, operatorsFurniture, operatorsHighlightHistory, ...game} = room.game;
      if (game.phase === 'wait') {
        if (operatorsArchive || operatorsFurniture !== undefined || game.items ||
            (sessionHighlights && operatorsHighlightHistory !== undefined)) return false;
        room.game=game; // An opted-out lobby never carries highlight data into the first round.
        return true;
      }
      if (!operatorsArchive || !Number.isFinite(game.startedAt) || at < operatorsArchive.time ||
          !Number.isSafeInteger(game.round) || !Array.isArray(game.members) ||
          (game.phase === 'final') !== (operatorsArchive.phase === 'review') ||
          !game.members.some(id => room.players.has(id))) return false;
      if (sessionHighlights && operatorsHighlightHistory !== undefined) {
        if (!validHistory(operatorsHighlightHistory,game.round)) return false;
        game.operatorsHighlightHistory=structuredClone(operatorsHighlightHistory);
      }
      if (game.items || (operatorsFurniture !== undefined &&
          !school?.furniture?.restore(game,operatorsFurniture,at))) return false;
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
    joinAllowed: ({game, players}) => game.phase === 'wait' && players.size < operatorsRules.maxPlayers,
    command(room, player, message, at) {
      if (typeof message.type === 'string' && message.type.startsWith('operators-') &&
          message.round !== undefined && message.round !== room.game.round) return false;
      if (message.type === 'start' || message.type === 'operators-rematch') {
        const rematch = message.type === 'operators-rematch';
        if (room.game.phase !== (rematch ? 'final' : 'wait') || room.owner !== player.id ||
            (rematch && message.round !== room.game.round)) return false;
        const members = [...room.players.values()].filter(record => record.socket).map(record => record.id);
        if (members.length < operatorsRules.minPlayers || members.length > operatorsRules.maxPlayers) return false;
        const previous=rounds.get(room);
        const edition=rematch ? previous?.nextEdition() : 0;
        let highlightHistory;
        if (sessionHighlights && rematch) {
          // Previous summaries are private to precisely the same admitted crew.
          const sameCrew=members.length===room.game.members.length &&
            members.every(id=>room.game.members.includes(id));
          highlightHistory=sameCrew ? room.game.operatorsHighlightHistory ?? [] : [];
          const highlight=sameCrew && previous?.highlight(player.id);
          if (highlight) {
            const {score,simulatedViews}=highlight;
            highlightHistory=[...highlightHistory,{round:room.game.round,score,simulatedViews}].slice(-historyLimit);
          }
        }
        if (rematch) {
          for (const record of room.players.values()) {
            pullAfter.delete(record);
            record.pose = null;
            record.poseAt = -Infinity;
            record.cameraPitch = undefined;
          }
          school?.rematch?.(room);
        }
        rounds.set(room, make(room, [player.id, ...members.filter(id => id !== player.id)], at,undefined,edition));
        const {operatorsHighlightHistory: _oldHighlights, ...game}=room.game;
        room.game = {...game, phase: 'filming', round: game.round + 1, members, startedAt: at,
          ...(highlightHistory && {operatorsHighlightHistory:highlightHistory})};
        return true;
      }
      const round = refresh(room,at);
      if (message.type === 'item' && school?.furniture) return school.furniture.command(room,player,message,at);
      if (school && message.type === 'emote') {
        const record = school.emote?.(room, player, message, at);
        if (!record) return false;
        round?.signal('comedy', record.position, at, record.animation);
        room.broadcast({type:'event', action:'emote', from:player.id, emote:record.animation.emote});
        return true;
      }
      if (school && message.type === 'door') {
        if (!school.door(room, player, message, at)) return false;
        rounds.get(room)?.captureDoors(at);
        const position = school.doorEvent?.(message.key);
        if (position) round?.signal('door', position, at);
        return true;
      }
      if (!round || !room.game.members.includes(player.id)) return false;
      if (message.type === 'operators-review') {
        if (room.owner !== player.id || !round.finish(at)) return false;
        enterReview(room,at);
        return true;
      }
      if (message.type === 'operators-play-highlight') {
        if (!sessionHighlights || message.round!==room.game.round) return false;
        const highlight=round.highlight(player.id);
        return !!highlight && round.command(player.id,'play',at,highlight.clip);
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
      return !!action && round.command(player.id, action, at, action === 'play' ? message.clip : message.target);
    },
    tick: refresh,
    disconnected(room, player, at) {
      rounds.get(room)?.disconnect(player.id, at);
      school?.furniture?.release(room,player,at);
    },
    snapshot: ({game}) => ({phase: school && game.phase === 'filming' ? 'round' : game.phase, round: game.round, caught: []}),
    snapshotFor(room, player, snapshot, at) {
      const view = rounds.get(room)?.snapshot(player.id);
      const state = school?.snapshot(room, player, at);
      if (!view) return state ? {...snapshot, game: {...snapshot.game, ...state}} : snapshot;
      return {
        ...snapshot,
        ...(view.phase === 'review' ? {players: snapshot.players.map(({id, name}) => ({id, name, pose: null}))} : {}),
        game: {...snapshot.game, ...state, operators: sessionHighlights && view.phase==='review'
          ? {...view,sessionHighlights:{best:rounds.get(room).highlight(player.id),recent:room.game.operatorsHighlightHistory ?? []}}
          : view},
      };
    },
    // Never expose this method to room command dispatch.
    signal(room, kind, position, at) { return refresh(room, at)?.signal(kind, position, at) ?? false; },
  };
}
