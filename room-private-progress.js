// Experimental private authority only. There is no client command, account,
// live LAN/Worker binding, or browser storage in this contract.
const version = 1;
const awardKind = 'chaos-panel-finish';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const teams = new Set(['blue', 'red', 'draw']);

export function createPrivateRoomProgress(storage) {
  function result(game) {
    if (!uuid.test(game.privateProgress?.incarnation) || game.phase !== 'final' ||
        game.resultReason !== 'time' || !teams.has(game.winner)) return null;
    return {incarnation: game.privateProgress.incarnation, round: game.round, winner: game.winner};
  }

  return {
    // Only for newly created private rooms, never infer evidence from old scoreboards.
    beginRoom(room) {
      if (!room.public) return {incarnation: crypto.randomUUID(), evidenceRound: 0, contributors: new Set()};
    },
    panelAccepted(game, slot) {
      const state = game.privateProgress;
      if (!state || game.phase !== 'round' || !game.ready.has(slot) || !game.roster.has(slot)) return;
      if (state.evidenceRound !== game.round) {
        state.evidenceRound = game.round;
        state.contributors.clear();
      }
      state.contributors.add(slot);
    },
    settle(game) {
      const settlement = result(game);
      const state = game.privateProgress;
      if (!settlement || !Number.isSafeInteger(game.round) || game.round < 1) return;
      const facts = [];
      // An empty authoritative final must also seal its round against a later replay.
      if (state.evidenceRound === game.round) {
        for (const slot of state.contributors) {
          const team = game.roster.get(slot)?.team;
          if (!game.ready.has(slot) || (team !== 'blue' && team !== 'red')) continue;
          const won = team === game.winner;
          facts.push({
            key: [settlement.incarnation, game.round, slot, awardKind, version],
            id: crypto.randomUUID(), won,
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
      const outcome = result(room.game);
      if (room.public || !outcome || !room.players.has(slot)) return;
      try {
        const sealed = storage.read(outcome.incarnation);
        const final = sealed?.final;
        if (final?.round !== outcome.round || final.winner !== outcome.winner) return;
        const profile = sealed.profiles.find(entry => entry.slot === slot);
        if (!profile) return;
        const fact = final.facts.find(entry => entry.key[2] === slot);
        const {xp, panels, wins} = profile;
        const achievements = [...(panels ? ['chaos-panelist'] : []), ...(wins ? ['chaos-round-winner'] : [])];
        return {
          version, scope: 'private-room-slot', xp, level: Math.min(10, 1 + Math.floor(xp / 30)),
          title: wins >= 3 ? 'chaos-veteran' : wins ? 'chaos-winner' : 'chaos-panelist',
          achievements, receipt: fact ? {id: fact.id, round: final.round, kind: awardKind} : null,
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
  for (const {key, won} of next.facts) {
    const slot = key[2];
    if (!profiles.has(slot)) {
      // Do not grow without bound or evict a profile and later double-count it.
      if (profiles.size >= 64) continue;
      profiles.set(slot, {slot, xp:0, panels:0, wins:0});
    }
    const profile = profiles.get(slot);
    profile.xp = Math.min(1_000_000, profile.xp + (won ? 10 : 5));
    profile.panels = Math.min(1_000_000, profile.panels + 1);
    if (won) profile.wins = Math.min(1_000_000, profile.wins + 1);
  }
  return {final: {round:next.round, winner:next.winner, facts:next.facts}, profiles:[...profiles.values()]};
}
