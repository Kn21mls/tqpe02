import plan from './round-start-v107.json' with {type:'json'};
import {createRoundTransfer} from './round-start.js';

export {secondsLeft, lineSpeed} from './round-start.js';
export const {authored, roundBytes, canStartRound, receiveRound, releaseRound, openRound, readPictures} =
  createRoundTransfer(plan);
