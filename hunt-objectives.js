import {repairSequence} from './panel-repair.js';

const kinds = ['sequence', 'balance', 'diagnose'];
const masks = [0b011, 0b111, 0b110];
const starts = [0b001, 0b011, 0b101, 0b010, 0b110, 0b100, 0b000];

export function huntObjective(seed, index, varied = true) {
  const kind = varied ? kinds[(seed + index) % kinds.length] : 'sequence';
  const draw = (seed * 17 + index * 11) % 29;
  if (kind === 'balance') return {kind, initial: starts[draw % starts.length], target: 0b111};
  if (kind === 'diagnose') {
    const bad = draw % 3;
    return {kind, readings: Array.from({length: 3}, (_, channel) =>
      channel === bad ? (draw % 2 ? 253 + draw % 7 : 199 + draw % 7) : 218 + (draw + channel * 7) % 24)};
  }
  return {kind, sequence: repairSequence(seed + index)};
}

export function toggleCircuit(state, button) {
  return state ^ masks[button - 1];
}

export function solvesHuntObjective(task, inputs) {
  if (!Array.isArray(inputs) || !inputs.length || inputs.length > 12 ||
      inputs.some(input => !Number.isInteger(input) || input < 1 || input > 3)) return false;
  if (task.kind === 'balance') return inputs.reduce(toggleCircuit, task.initial) === task.target;
  if (task.kind === 'diagnose') return inputs.length === 1 &&
    !withinVoltage(task.readings[inputs[0] - 1]);
  return inputs.length === 3 && task.sequence.every((value, index) => value === inputs[index]);
}

export function withinVoltage(voltage) { return voltage >= 210 && voltage <= 250; }
