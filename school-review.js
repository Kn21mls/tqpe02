const vector = value => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
const direction = value => vector(value) && Math.abs(Math.hypot(...value) - 1) <= .001;
const positive = value => Number.isFinite(value) && value > 0;
const requiredSeatIds = ['seat.305.01', 'seat.305.02', 'seat.305.03', 'seat.305.04'];

export function validateOperatorsReview(review) {
  const {roomId, bounds, entry, seats, screen} = review ?? {};
  if (roomId !== 'room.305' || !vector(bounds?.min) || !vector(bounds?.max)
      || !bounds.min.every((value, axis) => value < bounds.max[axis])) {
    throw new Error('Invalid bounds for room.305');
  }
  const inside = point => vector(point)
    && point.every((value, axis) => value >= bounds.min[axis] && value <= bounds.max[axis]);
  const pose = anchor => inside(anchor?.position) && direction(anchor.direction);
  if (!pose(entry) || entry.id !== 'entry.305.main') throw new Error('Invalid entry for room.305');
  if (!Array.isArray(seats) || seats.length < 4) throw new Error('Room 305 needs at least four seats');
  const ids = new Set();
  for (const seat of seats) {
    if (!pose(seat) || typeof seat.id !== 'string' || !/^seat\.305\.[a-z0-9-]+$/.test(seat.id) || ids.has(seat.id)
        || !/^sit-[a-z0-9-]+$/.test(seat.pose ?? '')) throw new Error('Invalid or duplicate seat in room.305');
    ids.add(seat.id);
  }
  for (const id of requiredSeatIds) {
    if (!ids.has(id)) throw new Error('Missing required seat: ' + id);
  }
  if (!pose(screen) || screen.id !== 'screen.305.board' || !positive(screen.width) || !positive(screen.height)) {
    throw new Error('Invalid screen for room.305');
  }
  return review;
}
