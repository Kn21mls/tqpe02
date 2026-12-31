// The network map for Hunt and rooms, small enough to arrive while the player
// already walks. tools/build-round-start.mjs authors it; round-start.json pins it.
import plan from './round-start.json' with {type:'json'};
import {canUnzip} from './rc07-transfer.js';
import {fieldOf, readVerified} from './school-start.js';

// One request per verified file, shared between the lobby and the game.
// A retry only forgets the failed file, even in a multi-part round.
export function sharedPack(file) {
  let current;
  function receive(report = () => {}) {
    const request = current ??= {received:0, watchers:new Set()};
    const {watchers} = request;
    watchers.add(report);
    report(request.received);
    request.arriving ??= readVerified(file, {priority:'high', report(bytes) {
      request.received = bytes;
      for (const watch of watchers) watch(bytes);
    }}).catch(error => {
      if (current === request) current = null;
      throw error;
    });
    return request.arriving.finally(() => watchers.delete(report));
  }

  function release() { current = null; }
  return {receive, release};
}

export function createRoundTransfer(plan) {
  const [round, pictures] = plan.files;
  const transfer = sharedPack(round);
  return {
    authored:plan.authored,
    roundBytes:round.transfer,
    canStartRound:hash => hash === plan.geometry && canUnzip && Boolean(globalThis.crypto?.subtle),
    receiveRound:transfer.receive,
    releaseRound:transfer.release,
    openRound:pack => ({core:pack.get('school').slice().buffer, field:fieldOf(pack.get('field'), pack.get('skyline'))}),
    readPictures:() => readVerified(pictures),
  };
}

export const {authored, roundBytes, canStartRound, receiveRound, releaseRound, openRound, readPictures} =
  createRoundTransfer(plan);

// Seconds until the round is here. The first moment after a request is a burst or
// a silence, so the speed of the building just received has the say when known.
export function secondsLeft({total, had, has, elapsed, speed = 0}) {
  const left = Math.max(0, total - has), probe = (has - had) / Math.max(.001, elapsed);
  if (!left) return 0;
  return Math.max(left / Math.max(1, probe), speed ? left / speed : 0);
}
// Bytes a second of a file that really came over the line; 0 for a cached one.
export function lineSpeed(url) {
  const entry = performance.getEntriesByName?.(new URL(url, document.baseURI).href).findLast(item => item.transferSize > 0);
  return entry ? 1000 * entry.transferSize / Math.max(1, entry.responseEnd - entry.responseStart) : 0;
}
