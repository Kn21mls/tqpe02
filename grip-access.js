// Enter advertises support. Only an accepted, visible grip list on the
// authoritative snapshot can offer a second pair of hands on this piece.
export function gripAccess(aim, game, self) {
  if (!aim || !game) return 'free';
  const item = game.items?.find(row => row.id === aim.id);
  if (!aim.remote && (!item?.owner || item.owner === self)) return 'free';
  if (!aim.heavy || game.grip2 !== true || item?.state !== 'push' ||
      !item.owner || !Array.isArray(item.grips) || !item.grips.length ||
      item.grips.length >= 3 || item.grips.some(g => g.id === self)) return 'busy';
  return 'help';
}
