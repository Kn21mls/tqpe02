import {compactSnapshots, createSnapshotReader} from './room-snapshots.js';

export async function discoverLan() {
  // The hosted site uses its existing internet transport. The LAN launcher serves this config.
  if (location.protocol !== 'http:') return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1800);
  try {
    const response = await fetch('/api/lan/config', {signal: controller.signal});
    if (!response.ok) return null;
    const config = await response.json();
    return config.protocol === 1 ? config : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export function createLanRoom(config, {onCode, onStatus, onSnapshot, onEvent}) {
  let socket, closed = false, ticket, code, mode, version, name;
  let deadline = 0, retryTimer, openTimer, pingTimer;
  let localId, welcome = false, latency = null;

  function send(message) {
    if (socket?.readyState === WebSocket.OPEN && socket.bufferedAmount < 8192) socket.send(JSON.stringify(message));
  }

  function stop(notify) {
    if (closed) return;
    closed = true;
    clearTimeout(retryTimer);
    clearTimeout(openTimer);
    clearInterval(pingTimer);
    socket?.close();
    if (notify) onStatus(notify);
  }

  function connect() {
    if (closed) return;
    const url = new URL('/api/lan/socket', location.origin);
    url.protocol = 'ws:';
    const next = new WebSocket(url);
    const readSnapshot = createSnapshotReader();
    socket = next;
    openTimer = setTimeout(() => next.close(), 3500);
    next.onopen = () => {
      if (closed || socket !== next) return;
      send({type: 'enter', version, code, mode, ticket, name, format: compactSnapshots});
    };
    next.onmessage = ({data}) => {
      if (closed || socket !== next) return;
      let message;
      try { message = JSON.parse(data); } catch { return; }
      if (message.type === 'error') {
        if (message.error !== 'room-action') stop(message.error);
        return;
      }
      if (message.type === 'welcome') {
        clearTimeout(openTimer);
        const returning = welcome;
        welcome = true;
        deadline = 0;
        ticket = message.ticket;
        code = message.code;
        mode = message.mode;
        localId = message.id;
        if (!returning) {
          const invite = new URL('/', config.base);
          invite.searchParams.set('room', code);
          onCode(code, invite.href, mode);
        }
        if (closed) return;
        onStatus('room-lan-ready');
        clearInterval(pingTimer);
        pingTimer = setInterval(() => send({type: 'ping', time: performance.now()}), 1800);
      }
      if (message.type === 'pong' && Number.isFinite(message.time)) {
        latency = Math.max(0, Math.round(performance.now() - message.time));
      }
      if (message.type === 'snapshot' && localId) {
        const snapshot = readSnapshot(message);
        if (snapshot) onSnapshot(snapshot, localId, latency);
      }
      if (message.type === 'event' && localId) onEvent?.(message, localId);
    };
    next.onclose = ({code: closeCode}) => {
      if (closed || socket !== next) return;
      clearTimeout(openTimer);
      clearInterval(pingTimer);
      if (closeCode === 4001) return stop('room-disconnected');
      if (!welcome) return stop('room-server');
      deadline ||= performance.now() + 18000;
      if (performance.now() >= deadline) return stop('room-disconnected');
      onStatus('room-reconnecting');
      retryTimer = setTimeout(connect, 750);
    };
  }

  return {
    start(mapVersion, roomCode, options) {
      version = mapVersion;
      code = roomCode; mode = options.mode; name = options.name;
      connect();
    },
    send(pose, yaw) { send({type: 'pose', pose: [...pose, Math.atan2(Math.sin(yaw), Math.cos(yaw))]}); },
    command(type, data) { send({type, ...data}); },
    close() {
      if (welcome) send({type: 'leave'});
      stop();
    },
  };
}
