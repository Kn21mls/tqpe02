// Shared availability rules. A future online transport must opt in independently of LAN.
export const gameModes = Object.freeze({
  free: {title: 'title', intro: 'intro', duration: 'factTimer', solo: 'solo', minPlayers: 1, maxPlayers: 1},
  hunt: {title: 'modeHunt', intro: 'huntIntro', duration: 'huntDuration', solo: 'hunt', lan: true, minPlayers: 2, maxPlayers: 12},
  chaos: {title: 'modeChaos', intro: 'chaosIntro', seconds: 60, lan: true, minPlayers: 2, maxPlayers: 12},
  seek: {title: 'modeSeek', intro: 'seekIntro', seconds: 90, lan: true, minPlayers: 2, maxPlayers: 12},
  operators: {title: 'modeOperators', intro: 'operatorsIntro', minPlayers: 2, maxPlayers: 4},
});

export function lanModeAvailable(id, advertisedModes) {
  return gameModes[id]?.lan === true && advertisedModes?.includes(id) === true;
}
