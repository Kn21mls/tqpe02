// Keep the same ceiling margin and footprint for jump/step and stance.
// Only a slow stance rise may consume the smaller safe part of its step.
const padding = .12;
const separation = .00001;

export function createHeadroomProbe(positionProbe, up, radius, hit) {
  const offsets = [[0, 0], [-radius, 0], [radius, 0], [0, -radius], [0, radius]];
  function nearest(position, rise, dx, dz, stopAtFirst) {
    let distance = Infinity;
    for (const [x, z] of offsets) {
      positionProbe.set(position.x + x + dx, position.y, position.z + z + dz);
      const block = hit(positionProbe, up, Math.min(rise + padding, distance));
      if (!block) continue;
      const contact = Number.isFinite(block.distance) ? block.distance : 0;
      if (stopAtFirst) return contact;
      distance = Math.min(distance, contact);
      if (distance <= padding + separation) break;
    }
    return distance;
  }
  return {
    clear(position, rise, dx = 0, dz = 0) {
      return nearest(position, rise, dx, dz, true) === Infinity;
    },
    stanceStep(position, rise) {
      if (Math.abs(rise) <= .001) return 0;
      if (rise < 0) return rise;
      const distance = nearest(position, rise, 0, 0, false);
      return Math.min(rise, Math.max(0, distance - padding - separation));
    },
  };
}
