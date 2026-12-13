import {Vector3} from 'three';

// Match the relevant standing width, while leaving the ankles above the
// support surface. These probes are bounded; they are not a Rapier capsule.
const radius = .23;
const footprint = [[0, 0], [-radius, 0], [radius, 0], [0, -radius], [0, radius]];

export function createRagdollClearance(segmentClear, height = 1.75) {
  const from = new Vector3(), to = new Vector3();
  return (x, y, z, game) => footprint.every(([dx, dz]) => {
    from.set(x + dx, y + .05, z + dz);
    to.set(x + dx, y + height, z + dz);
    return segmentClear(from, to, game);
  });
}
