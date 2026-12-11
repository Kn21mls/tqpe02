// Experimental receipts live only for this LAN round. They are not a durable XP balance.
// Private state rather than client payloads, browser storage, or a persistence hook.
export function createLanRoundProgress() {
  const open = new WeakMap();

  return {
    panelAccepted(game, contributor) {
      if (game.phase !== 'round' || !Number.isSafeInteger(game.round) || game.round < 1 ||
          !game.ready.has(contributor) || !game.roster.has(contributor)) return;
      let tracked = open.get(game);
      if (!tracked || tracked.round !== game.round) {
        tracked = {round:game.round, contributors:new Set(), final:null};
        open.set(game, tracked);
      }
      tracked.contributors.add(contributor);
    },

    settle(game) {
      if (game.phase !== 'final') return;
      const tracked = open.get(game);
      if (!tracked || tracked.round !== game.round || tracked.final) return;
      tracked.final = new Map();
      if (game.resultReason !== 'time' || !['blue','red','draw'].includes(game.winner)) return;
      for (const id of tracked.contributors) {
        const role = game.roster.get(id);
        if (!role || !game.ready.has(id) || !['blue','red'].includes(role.team)) continue;
        tracked.final.set(id, Object.freeze({
          version:1, scope:'lan-preview', mode:'chaos', round:game.round,
          receiptId:crypto.randomUUID(),
          sources: Object.freeze(role.team === game.winner ? ['panel','team-win'] : ['panel']),
          previewXp: role.team === game.winner ? 10 : 5,
        }));
      }
      tracked.contributors.clear();
    },

    view(game, player) {
      const tracked = open.get(game);
      if (game.phase !== 'final' || tracked?.round !== game.round) return undefined;
      return tracked.final?.get(player.id);
    },
  };
}
