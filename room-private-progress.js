// Experimental private authority only. There is no client command, account,
// live LAN/Worker binding, or browser storage in this contract.
const version = 1;
const maxCounter = 1_000_000;
const maxRelayClearsPerRound = 256;
const awardKind = 'chaos-panel-finish';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const teams = new Set(['blue', 'red', 'draw']);

export function createPrivateRoomProgress(storage, mode = 'chaos') {
  const hunt = mode === 'hunt', seek = mode === 'seek';
  function result(game) {
    if (!uuid.test(game.privateProgress?.incarnation) || game.phase !== 'final') return null;
    const {winner, resultReason} = game;
    const normalHunt = (winner === 'students' && resultReason === 'quota') ||
      (winner === 'monster' && (resultReason === 'time' || resultReason === 'all-caught')) ||
      (winner === 'abandoned' && (resultReason === 'not-ready' || resultReason === 'not-enough-players'));
    const normalSeek = (winner === 'monster' && resultReason === 'all-caught') ||
      (winner === 'students' && resultReason === 'time') ||
      (winner === 'abandoned' && ['not-ready','not-enough-players'].includes(resultReason));
    if (hunt ? !normalHunt : seek ? !normalSeek : resultReason !== 'time' || !teams.has(winner)) return null;
    return {incarnation: game.privateProgress.incarnation, round: game.round, winner,
      ...(hunt || seek ? {mode, resultReason} : {})};
  }

  return {
    // Only for newly created private rooms, never infer evidence from old scoreboards.
    beginRoom(room) {
      if (!room.public) return {incarnation: crypto.randomUUID(), evidenceRound: 0, contributors: new Set()};
    },
    contributionAccepted(game, slot) {
      const state = game.privateProgress;
      if (!state || game.phase !== 'round' || !game.ready.has(slot) || !game.roster.has(slot)) return;
      if (state.evidenceRound !== game.round) {
        state.evidenceRound = game.round;
        state.contributors.clear();
      }
      state.contributors.add(slot);
      if (seek) {
        const finds = state.finds ??= {round:game.round,count:0};
        if (finds.round !== game.round) { finds.round=game.round; finds.count=0; }
        finds.count++;
        return;
      }
      if (hunt) {
        const repairs = state.repairs ??= {round:game.round, bySlot:new Map()};
        if (repairs.round !== game.round) {
          repairs.round = game.round;
          repairs.bySlot.clear();
        }
        repairs.bySlot.set(slot,(repairs.bySlot.get(slot) ?? 0) + 1);
        return;
      }
      if (!game.chaosRelay) return;
      // Legacy active checkpoints contain only contributor identities. The first
      // newly accepted relay panel starts the real count; never estimate old ones.
      const relay = state.relay ??= {round:game.round, bySlot:new Map()};
      if (relay.round !== game.round) {
        relay.round = game.round;
        relay.bySlot.clear();
      }
      relay.bySlot.set(slot, Math.min(maxRelayClearsPerRound, (relay.bySlot.get(slot) ?? 0) + 1));
    },
    settle(game) {
      const settlement = result(game);
      const state = game.privateProgress;
      if (!settlement || !Number.isSafeInteger(game.round) || game.round < 1) return;
      const facts = [];
      // An empty authoritative final must also seal its round against a later replay.
      if (state.evidenceRound === game.round) {
        for (const slot of state.contributors) {
          const role = game.roster.get(slot);
          if (!game.ready.has(slot) || !role) continue;
          if (seek) {
            // No victim, location or cover identifier enters the award.
            const count = state.finds?.round === game.round ? state.finds.count : 0;
            if (game.winner === 'monster' && role.role === 'seeker' && game.hunter === slot && count > 0) facts.push({
              key:[settlement.incarnation,game.round,slot,'seek-inspection-win',version],
              id:crypto.randomUUID(), won:true, seekFinds:count,
            });
            continue;
          }
          if (hunt) {
            const count = state.repairs?.round === game.round ? state.repairs.bySlot.get(slot) : 0;
            if (game.winner === 'students' && role.role === 'student' && count > 0) facts.push({
              key:[settlement.incarnation,game.round,slot,'hunt-repair-quota',version],
              id:crypto.randomUUID(), won:true, huntRepairs:count,
            });
            continue;
          }
          const {team} = role;
          if (team !== 'blue' && team !== 'red') continue;
          const won = team === game.winner;
          facts.push({
            key: [settlement.incarnation, game.round, slot, awardKind, version],
            id: crypto.randomUUID(), won,
            ...(game.chaosRelay && state.relay?.round === game.round && state.relay.bySlot.has(slot)
              ? {relayClears:state.relay.bySlot.get(slot)} : {}),
          });
        }
      }
      try {
        storage.sealRound({...settlement, facts});
      } catch {
        // Storage failure must not change the gameplay result. No fallback award.
      }
    },
    view(room, slot) {
      // Hunt/Seek progression is only an own-account test view, never an extra room wire field.
      if (hunt || seek) return;
      const outcome = result(room.game);
      if (room.public || !outcome || !room.players.has(slot)) return;
      try {
        const sealed = storage.read(outcome.incarnation);
        const final = sealed?.final;
        if (final?.round !== outcome.round || final.winner !== outcome.winner) return;
        const profile = sealed.profiles.find(entry => entry.slot === slot);
        if (!profile) return;
        const fact = final.facts.find(entry => entry.key[2] === slot);
        const {xp, panels, wins, relayRounds = 0, relayClears = 0} = profile;
        const relayAnchor = relayRounds >= 2 && relayClears >= 3;
        const achievements = [
          'chaos-panelist', ...(wins ? ['chaos-round-winner'] : []),
          ...(relayAnchor ? ['chaos-relay-anchor'] : []),
        ];
        const unlockedTitles = [
          'chaos-panelist', ...(wins ? ['chaos-winner'] : []),
          ...(wins >= 3 ? ['chaos-veteran'] : []), ...(relayAnchor ? ['chaos-relay-anchor'] : []),
        ];
        return {
          version, scope: 'private-room-slot', xp, level: Math.min(10, 1 + Math.floor(xp / 30)),
          title: wins >= 3 ? 'chaos-veteran' : wins ? 'chaos-winner' : 'chaos-panelist',
          achievements, unlockedTitles,
          stats:{eligibleRounds:panels, wins, relayRounds, relayClears},
          receipt: fact ? {id: fact.id, round: final.round, kind: awardKind} : null,
        };
      } catch {
        return undefined;
      }
    },
  };
}

// A trusted storage adapter MUST transact read/compare/write as one operation.
// Persist only the immutable highest finalized round and bounded slot profiles;
// a lower/equal round never replaces the original, even after a process restart.
export function applyPrivateRoomSettlement(prior, next) {
  if (prior && next.round <= prior.final.round) return prior;
  const profiles = new Map((prior?.profiles ?? []).map(profile => [profile.slot, {...profile}]));
  for (const {key, won, relayClears} of next.facts) {
    const slot = key[2];
    if (!profiles.has(slot)) {
      // Do not grow without bound or evict a profile and later double-count it.
      if (profiles.size >= 64) continue;
      profiles.set(slot, {slot, xp:0, panels:0, wins:0});
    }
    const profile = profiles.get(slot);
    profile.xp = Math.min(maxCounter, profile.xp + (won ? 10 : 5));
    profile.panels = Math.min(maxCounter, profile.panels + 1);
    if (won) profile.wins = Math.min(maxCounter, profile.wins + 1);
    if (Number.isSafeInteger(relayClears) && relayClears > 0 && relayClears <= maxRelayClearsPerRound) {
      profile.relayRounds = Math.min(maxCounter, (profile.relayRounds ?? 0) + 1);
      profile.relayClears = Math.min(maxCounter, (profile.relayClears ?? 0) + relayClears);
    }
  }
  return {final: {round:next.round, winner:next.winner, facts:next.facts}, profiles:[...profiles.values()]};
}
