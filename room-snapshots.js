export const compactSnapshots = 2;

// Posture is optional presentation data on a server-accepted position.
export const poseCrouched = 1;
export const poseAirborne = 2;
export const poseDown = 4;
// Authority-only visual flag. Client pose packets still accept only crouch/air.
export const poseCarryingPeer = 8;
export function readPoseFlags(value) {
  return Number.isInteger(value) && value >= 0 && value <= (poseCrouched | poseAirborne) ? value : undefined;
}

export function createSnapshotWriter() {
  let previousRoster;
  return snapshot => {
    const roster = snapshot.players.map(({id, name, role, team}) => [id, name, role, team]);
    const signature = JSON.stringify(roster);
    const needsRoster = signature !== previousRoster;
    previousRoster = signature;
    const flags = snapshot.players.map(({pose, body}) => pose ? body ?? null : null);
    return JSON.stringify({
      ...snapshot,
      format: compactSnapshots,
      players: snapshot.players.map(({pose}) => pose),
      ...(needsRoster ? {roster} : {}),
      ...(flags.some(value => value != null) ? {bodies: flags} : {})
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
      players: roster.map(([id, name, role, team], index) => {
        const pose = snapshot.players[index];
        const flags = snapshot.bodies?.[index];
        const body = !pose ? undefined : flags === poseDown ? poseDown
          : Number.isInteger(flags) && flags >= poseCarryingPeer && flags <= poseCarryingPeer + (poseCrouched | poseAirborne)
            ? flags : readPoseFlags(flags);
        return {id, name, role, team, pose, ...(body === undefined ? {} : {body})};
      })
    };
  };
}
