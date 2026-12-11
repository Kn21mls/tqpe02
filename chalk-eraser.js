const radiusSquared = .075 ** 2;

// The reticle chooses the nearest mark on the actual hit board, not another
// board that happens to share its material or sit back-to-back.
export function nearestChalkStroke(strokes, board, point) {
  let best = -1, closest = radiusSquared;
  for (let i = strokes.length - 1; i >= 0; i--) {
    const stroke = strokes[i];
    if (stroke.board !== board) continue;
    const points = stroke.points;
    for (let j = 0; j < points.length; j++) {
      const a = points[j], b = points[j + 1] ?? a;
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const x = point.x - a.x, y = point.y - a.y, z = point.z - a.z;
      const length = dx * dx + dy * dy + dz * dz;
      const t = length ? Math.min(1, Math.max(0, (x * dx + y * dy + z * dz) / length)) : 0;
      const distance = (x - dx * t) ** 2 + (y - dy * t) ** 2 + (z - dz * t) ** 2;
      if (distance < closest) { best = i; closest = distance; }
    }
  }
  return best;
}
