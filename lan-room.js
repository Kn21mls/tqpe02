import {compactSnapshots, createSnapshotReader} from './room-snapshots.js';

import {readRoomService, roomSocketURL} from './room-service.js';

export async function discoverRoomService() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1800);
  try {
    const response = await fetch('/room-service.json', {signal: controller.signal, cache: 'no-store'});
    if (!response.ok) return null;
    const config = await response.json();
    return readRoomService(config, location.origin);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export function createServerRoom(config, {onCode, onStatus, onSnapshot, onEvent}) {
  let socket, closed = false, ticket, code, options, version;
  let deadline = 0, retryTimer, openTimer, pingTimer;
  let lastPose, nextPoseRefresh = 0;
  let localId, ownerEpoch, round, welcome = false, latency = null;

  function send(message) {
    if (socket?.readyState !== WebSocket.OPEN || socket.bufferedAmount >= 8192) return false;
    socket.send(JSON.stringify(message));
    return true;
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
    const next = new WebSocket(roomSocketURL(config, code, options));
    const readSnapshot = createSnapshotReader();
    socket = next;
    openTimer = setTimeout(() => next.close(), 15000);
    next.onopen = () => {
      if (closed || socket !== next) return;
      send({type: 'enter', version, code, ticket, ...options, format: compactSnapshots, ownerEpoch: true, panelRepair: true, huntLid: true});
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
        lastPose = null;
        deadline = 0;
        ticket = message.ticket;
        code = message.code;

        localId = message.id;
        if (!returning) {
          const invite = new URL('/', config.base);
          invite.searchParams.set('room', code);
          onCode(code, invite.href, message.mode, message.max);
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
        if (snapshot) {
          ownerEpoch = snapshot.ownerEpoch;
          round = snapshot.game?.round;
          onSnapshot(snapshot, localId, latency);
        }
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
    start(mapVersion, roomCode, roomOptions) {
      version = mapVersion;
      code = roomCode;
      options = roomOptions;
      connect();
    },
    send(pose, yaw) {
      const time = performance.now();
      const packed = [...pose, Math.atan2(Math.sin(yaw), Math.cos(yaw))]
        .map(value => Math.round(value * 1000) / 1000);
      if (lastPose && time < nextPoseRefresh && packed.every((value, index) => value === lastPose[index])) return;
      if (send({type: 'pose', pose: packed})) {
        lastPose = packed;
        nextPoseRefresh = time + 1000;
      }
    },
    command(type, data) {
      send(type === 'start' ? {type, ownerEpoch, round} : {type, ...data});
    },
    close() {
      if (welcome) send({type: 'leave'});
      stop();
    },
  };
}
