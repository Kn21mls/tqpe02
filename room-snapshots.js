export const compactSnapshots = 2;

export function createSnapshotWriter() {
  let previousRoster;
  return snapshot => {
    const roster = snapshot.players.map(({id, name, role, team}) => [id, name, role, team]);
    const signature = JSON.stringify(roster);
    const needsRoster = signature !== previousRoster;
    previousRoster = signature;
    return JSON.stringify({
      ...snapshot,
      format: compactSnapshots,
      players: snapshot.players.map(({pose}) => pose),
      ...(needsRoster ? {roster} : {})
    });
  };
}

export function createSnapshotReader() {
  let roster;
  return snapshot => {
    if (snapshot.format !== compactSnapshots) return snapshot;
    if (snapshot.roster) roster = snapshot.roster;
    if (!roster || roster.length !== snapshot.players.length) return null;
    return {
      ...snapshot,
      players: roster.map(([id, name, role, team], index) => ({
        id, name, role, team, pose: snapshot.players[index]
      }))
    };
  };
}
