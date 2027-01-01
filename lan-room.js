import {compactSnapshots, createSnapshotReader, poseAirborne, poseCrouched, poseDown} from './room-snapshots.js';

import {v108RoomMap} from './room-map-version.js';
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
  let lastPose, lastBody, lastPitch, lastPoseAt = -Infinity, operators = false;
  let mimicSampling = false, crouchStart = null;
  let localId, ownerEpoch, round, welcome = false, latency = null;
  let commandAcks = false, commandSeq = 0, replayOnSnapshot = false;
  const unacknowledged = new Map();

  function send(message) {
    if (socket?.readyState !== WebSocket.OPEN || socket.bufferedAmount >= 8192) return false;
    socket.send(JSON.stringify(message));
    return true;
  }

  function stop(notify) {
    if (closed) return;
    closed = true;
    unacknowledged.clear();
    clearTimeout(retryTimer);
    clearTimeout(openTimer);
    clearInterval(pingTimer);
    socket?.close();
    if (notify) onStatus(notify);
  }

  function connect() {
    if (closed) return;
    // A practice room lives in this page and brings its own line.
    const next = config.open?.() ?? new WebSocket(roomSocketURL(config, code, options));
    const readSnapshot = createSnapshotReader();
    socket = next;
    openTimer = setTimeout(() => next.close(), 15000);
    next.onopen = () => {
      if (closed || socket !== next) return;
      const {mapVersion: _routeOnly, chaosCircuit: _circuitFromService, operatorsAssignment: _assignmentFromService, ...entryOptions} = options;
      const seekSearch = config.kind === 'lan' && config.seekSearch && (entryOptions.mode === 'seek' || code);
      const huntSteps = config.kind === 'lan' && config.huntSteps && (entryOptions.mode === 'hunt' || code);
      const chaosCircuit = config.kind === 'lan' && config.chaosCircuit === true && (entryOptions.mode === 'chaos' || code);
      const operatorsAssignment = (entryOptions.mode === 'operators' || code) &&
        (version === v108RoomMap || (config.kind === 'lan' && config.operatorsAssignment === true));
      send({type: 'enter', version, code, ticket, ...entryOptions, ...(chaosCircuit ? {chaosCircuit:true} : {}),
        ...(operatorsAssignment ? {operatorsAssignment:true} : {}), ...(seekSearch ? {seekSearch:true} : {}), ...(huntSteps ? {huntSteps:true, huntSync:true} : {}), format: compactSnapshots, ownerEpoch: true, panelRepair: true, huntLid: true, huntTasks: true, commandAcks: true, shove: true, bodyCarry: true, chaosDelivery: true, seekTools: true, grip2: true});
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
        commandAcks = message.commandAcks === true;
        replayOnSnapshot = returning && commandAcks;
        lastPose = null;
        lastPoseAt = -Infinity;
        mimicSampling = false;
        crouchStart = null;
        deadline = 0;
        ticket = message.ticket;
        code = message.code;

        localId = message.id;
        operators = message.mode === 'operators';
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
          if (round !== snapshot.game?.round) {
            round = snapshot.game?.round;
            for (const [seq, {command}] of unacknowledged) {
              if (command.round !== round) unacknowledged.delete(seq);
            }
          }
          mimicSampling = config.kind === 'lan' && snapshot.mode === 'chaos' &&
            snapshot.game?.phase === 'wait' && snapshot.game?.mimicMotion === true;
          if (!mimicSampling) crouchStart = null;
          if (replayOnSnapshot) {
            replayOnSnapshot = false;
            for (const [seq, {command}] of unacknowledged) {
              if (command.round !== round || command.type === 'start') unacknowledged.delete(seq);
              else send(command);
            }
          }
          onSnapshot(snapshot, localId, latency);
        }
      }
      if (message.type === 'command-ack' && typeof message.accepted === 'boolean') {
        const pending = unacknowledged.get(message.seq);
        if (pending && pending.command.round === message.round) {
          unacknowledged.delete(message.seq);
          pending.onResult?.(message.accepted);
        }
      }
      if (message.type === 'event' && localId) onEvent?.(message, localId);
    };
    next.onclose = ({code: closeCode}) => {
      if (closed || socket !== next) return;
      clearTimeout(openTimer);
      clearInterval(pingTimer);
      // An in-progress hold belongs to this connection. The authority
      // clears it on reattach; never replay it into a later attempt.
      for (const [seq, {onResult}] of unacknowledged) {
        if (!onResult) continue;
        unacknowledged.delete(seq);
        onResult(false);
      }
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
    send(pose, yaw, body, pitch) {
      const time = performance.now();
      const packed = [...pose, Math.atan2(Math.sin(yaw), Math.cos(yaw))]
        .map(value => Math.round(value * 1000) / 1000);
      const cameraPitch = operators && Number.isFinite(pitch) ? Math.min(1.57, Math.max(-1.57, Math.round(pitch * 1000) / 1000)) : undefined;
      // A stationary crouch otherwise sends only its transition and 1s
      // heartbeats, too sparse for witnessed motion. Sample one short burst
      // on real crouch input, not for the entire hold or in ordinary rooms.
      if (mimicSampling && (body & poseCrouched) && !(body & (poseAirborne | poseDown))) crouchStart ??= time;
      else crouchStart = null;
      const burst = crouchStart !== null && time - crouchStart < 520;
      const refresh = burst ? 100 : operators ? 250 : 1000;
      if (lastPose && lastPitch === cameraPitch && lastBody === body && time - lastPoseAt < refresh &&
          packed.every((value, index) => value === lastPose[index])) return;
      if (send({type: 'pose', pose: packed, body, ...(cameraPitch !== undefined ? {pitch:cameraPitch} : {})})) {
        lastPose = packed;
        lastBody = body;
        lastPitch = cameraPitch;
        lastPoseAt = time;
      }
    },
    // Supplying a local result handler marks a transient (non-replayable)
    // action. It is never serialized or assumed successful without an ACK.
    command(type, data, onResult) {
      const command = type === 'start' ? {type, ownerEpoch, round} : {type, ...data};
      if (!commandAcks) return send(command);
      if (!Number.isSafeInteger(command.round) || unacknowledged.size >= 64) return false;
      command.seq = ++commandSeq;
      if (!send(command)) return false;
      unacknowledged.set(command.seq, {command, onResult});
      return true;
    },
    close() {
      if (welcome) send({type: 'leave'});
      stop();
    },
  };
}
