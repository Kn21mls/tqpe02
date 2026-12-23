// The network map for Hunt and rooms, small enough to arrive while the player
// already walks. tools/build-round-start.mjs authors it; round-start.json pins it.
import plan from './round-start.json' with {type:'json'};
import {canUnzip} from './rc07-transfer.js';
import {fieldOf, readVerified} from './school-start.js';

const [round, pictures] = plan.files;
export const authored = plan.authored;
export const roundBytes = round.transfer;
export const canStartRound = hash => hash === plan.geometry && canUnzip && Boolean(globalThis.crypto?.subtle);

// The lobby may ask first and the game later: both follow one download.
let arriving, received = 0;
const watchers = new Set();
export function receiveRound(report = () => {}) {
  watchers.add(report);
  report(received);
  arriving ??= readVerified(round, {priority:'high', report(bytes) {
    received = bytes;
    for (const watch of watchers) watch(bytes);
  }}).catch(error => { arriving = undefined; throw error; });
  return arriving.finally(() => watchers.delete(report));
}

// Ten megabytes nobody needs once the school stands.
export const releaseRound = () => { arriving = undefined; };

// A copy of the model, so the parser may keep or detach its buffer.
export const openRound = pack => ({core:pack.get('school').slice().buffer, field:fieldOf(pack.get('field'))});
export const readPictures = () => readVerified(pictures);
