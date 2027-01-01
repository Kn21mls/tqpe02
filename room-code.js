// Invitations are short and omit I/O/0/1. A code locates a room, never a
// player. Tickets and owner epochs stay independent of the invitation.
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const roomCodePattern = /^(?:[A-Z0-9]{5}|[A-F0-9]{10})$/;
export function createRoomCode() {
  let code = '';
  for (const value of crypto.getRandomValues(new Uint8Array(5))) code += alphabet[value & 31];
  return code;
}

// Preserve the original room sequence for existing ten-character invites.
export const roomSeed = code => parseInt(code, code.length === 5 ? 36 : 16) >>> 0;
