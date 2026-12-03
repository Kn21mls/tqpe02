// Only fields safe for a public listing. Disconnected players still hold a slot.
export function listableRoom(room) {
  if (!room || !Number.isInteger(room.capacity) || room.players.size >= room.capacity ||
      !room.rules.joinAllowed(room)) return null;
  let players = 0;
  for (const player of room.players.values()) {
    if (player.socket?.readyState === 1) players++;
  }
  return players ? {code: room.code, mode: room.mode, players, capacity: room.capacity} : null;
}
