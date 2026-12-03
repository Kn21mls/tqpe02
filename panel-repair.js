const sequences = [[1, 2, 3], [1, 3, 2], [2, 1, 3], [2, 3, 1], [3, 1, 2], [3, 2, 1]];

export function repairSequence(seed) {
  return sequences[seed % sequences.length];
}

export function isRepairComplete(seed, switches) {
  return Array.isArray(switches) && switches.length === 3 &&
    repairSequence(seed).every((value, index) => value === switches[index]);
}
