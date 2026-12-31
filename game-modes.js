// Shelved modes remain accessible by invitation. Keep the public list aligned
// with the welcome page and landing-flight.js.
// Each server advertises which implemented multiplayer modes it can host.
export const gameModes = Object.freeze({
  free: {title: 'title', intro: 'intro', duration: 'factTimer', solo: 'solo', minPlayers: 1, maxPlayers: 1},
  hunt: {title: 'modeHunt', intro: 'huntIntro', duration: 'huntDuration', solo: 'hunt', multiplayer: true, minPlayers: 2, maxPlayers: 12},
  chaos: {title: 'modeChaos', intro: 'chaosIntro', seconds: 60, shelved: true, multiplayer: true, minPlayers: 2, maxPlayers: 12},
  seek: {title: 'modeSeek', intro: 'seekIntro', seconds: 90, multiplayer: true, minPlayers: 2, maxPlayers: 12},
  operators: {title: 'modeOperators', intro: 'operatorsIntro', multiplayer: true, seconds: 180, minPlayers: 2, maxPlayers: 4},
});

export const offeredModes = Object.freeze(Object.keys(gameModes).filter(id => !gameModes[id].shelved));

export function roomModeAvailable(id, advertisedModes) {
  return gameModes[id]?.multiplayer === true && advertisedModes?.includes(id) === true;
}
