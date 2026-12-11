// The authority samples one private, anonymous count per second. Keep the
// per-hider hysteresis out of snapshots and out of persisted room state.
const enterRangeSquared = 8 ** 2;
const exitRangeSquared = 9 ** 2;
const floorTolerance = 1.8;
const cadenceMs = 1000;

export function createSeekProximity() {
  const rooms = new WeakMap();
  return {
    tick(room, time, coverEntry) {
      const {game, players} = room;
      const seeker = players.get(game.hunter);
      if (game.phase !== 'round' || !seeker?.socket || !seeker.pose ||
          !game.ready.has(seeker.id) || game.caught.has(seeker.id)) {
        rooms.delete(room);
        return;
      }
      let row = rooms.get(room);
      if (row?.round !== game.round || row.seeker !== seeker.id) {
        row = {round: game.round, seeker: seeker.id, next: time, nearby: new Set()};
        rooms.set(room, row);
      }
      if (time < row.next) return;
      row.next = time + cadenceMs;
      const [sx, sy, sz] = seeker.pose;
      const next = new Set();
      for (const [id, record] of game.roster) {
        const peer = players.get(id);
        if (record.role !== 'hider' || !game.ready.has(id) || !peer?.socket || !peer.pose || game.caught.has(id)) continue;
        // The cover entry is part of the map contract and uses floor height.
        // Include occupied covers in this counter without exposing which one.
        const concealed = coverEntry(game, id);
        const [x, y, z] = concealed ? [concealed.x, concealed.y, concealed.z] : peer.pose;
        if (Math.abs(y - sy) >= floorTolerance) continue;
        const rangeSquared = row.nearby.has(id) ? exitRangeSquared : enterRangeSquared;
        if ((x - sx) ** 2 + (z - sz) ** 2 <= rangeSquared) next.add(id);
      }
      row.nearby = next;
    },
    forPlayer(room, id) {
      const row = rooms.get(room);
      return room.game.phase === 'round' && row?.round === room.game.round && row.seeker === id
        ? row.nearby.size : null;
    },
  };
}
