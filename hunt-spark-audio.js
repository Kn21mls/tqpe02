// The wire format is an array of live panel indices with duplicates for distinct
// wrong switches. Baseline the first snapshot; don't play old sparks on rejoin.
export function newHuntSparks(game, previous) {
  if (!game.sparks?.length || game.phase !== 'round' || previous?.phase !== 'round' ||
      game.round !== previous.round) return [];
  const pending = new Map();
  for (const index of previous.sparks ?? []) pending.set(index, (pending.get(index) ?? 0) + 1);
  const fresh = new Set();
  for (const index of game.sparks) {
    const known = pending.get(index) ?? 0;
    if (known > 0) pending.set(index, known - 1);
    else fresh.add(index);
  }
  // At most one quiet voice per panel per update, even if several arrive together.
  return [...fresh];
}
