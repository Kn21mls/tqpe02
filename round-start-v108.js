// The foyer already holds the shell and the light. The remaining verified
// parts restore the exact school before the first authoritative frame.
import plan from './school-start.json' with {type:'json'};
import {sharedPack} from './round-start.js';
import {canStartFast, furniture, decor, whole, joinSchool, readPack, authoredImages} from './school-start.js';

export {secondsLeft, lineSpeed} from './round-start.js';
export const authored = plan.authored;
export const canStartRound = canStartFast;
export const readPictures = () => readPack(authoredImages);

const files = [furniture, decor, whole].map(index => plan.files[index]);
const parts = files.map(sharedPack);
export const roundBytes = files.reduce((total, file) => total + file.transfer, 0);

export function receiveRound(report = () => {}) {
  const received = files.map(() => 0);
  return Promise.all(parts.map((part, index) => part.receive(bytes => {
    received[index] = bytes;
    report(received.reduce((total, size) => total + size, 0));
  })));
}

export function releaseRound() {
  for (const part of parts) part.release();
}

export async function openRound([chairs, detail, scene], {building, field}) {
  const core = await joinSchool([building, chairs, detail], scene);
  return {core, field:field()};
}
