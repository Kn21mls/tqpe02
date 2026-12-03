export const roomMessageLimit = 1024;
const messagesPerSecond = 65;
const encoder = new TextEncoder();

// The transport supplies an accepted socket and its text frames.
export function createRoomMessageHandler(hub, socket, now = () => performance.now()) {
  let windowStart = now();
  let count = 0;
  return text => {
    const time = now();
    if (time - windowStart >= 1000) {
      windowStart = time;
      count = 0;
    }
    const admission = typeof text === 'string' && text.length <= roomMessageLimit;
    if (!admission || ++count > messagesPerSecond || encoder.encode(text).length > roomMessageLimit) {
      socket.close(1008, 'message limit');
      return;
    }
    let message;
    try { message = JSON.parse(text); } catch { return; }
    hub.receive(socket, message);
  };
}
