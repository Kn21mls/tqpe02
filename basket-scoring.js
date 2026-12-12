// Keep the same scoring aperture; test the descending crossing of the rim plane.
const aperture = .103;

export function crossedBasket(previous, current, rim) {
  if (!previous || !(previous.y > rim.y && current.y <= rim.y)) return false;
  const t = (previous.y - rim.y) / (previous.y - current.y);
  const x = previous.x + (current.x - previous.x) * t;
  const z = previous.z + (current.z - previous.z) * t;
  return (x - rim.x) ** 2 + (z - rim.z) ** 2 < aperture ** 2;
}
