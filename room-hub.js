import {randomBytes} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {compactSnapshots, createSnapshotWriter} from './room-snapshots.js';

export const roomCapacity = 12;
export const snapshotInterval = 50;
export const reconnectGrace = 20000;
const snapshotBackpressure = 4096;
const roomCodePattern = /^[A-F0-9]{10}$/;
const versionPattern = /^[a-f0-9]{64}$/;
const roundNumber = number => Math.round(number * 1000) / 1000;

function safePose(value) {
  if (!Array.isArray(value) || value.length !== 4 ||
      !value.every(n => Number.isFinite(n) && Math.abs(n) <= 1000)) return null;
  return value.map(roundNumber);
}

export function createRoomHub({mapVersion, modes, capacity = roomCapacity, fixedRoomCode, now = () => performance.now()}) {
  if (fixedRoomCode != null && (typeof fixedRoomCode !== 'string' || !roomCodePattern.test(fixedRoomCode))) {
    throw new TypeError('Invalid fixed room code');
  }
  const rooms = new Map();
  const clients = new Map();

  function send(socket, payload) {
    if (socket.readyState === 1 && socket.bufferedAmount < 65536) {
      socket.send(JSON.stringify(payload));
    }
  }

  function fail(socket, error) {
    send(socket, {type: 'error', error});
  }

  function connected(room) {
    return [...room.players.values()].filter(player => player.socket);
  }

  function setOwner(room, id) {
    if (room.owner === id) return;
    room.owner = id;
    room.ownerEpoch++;
  }

  function removePlayer(room, player) {
    room.players.delete(player.id);
    room.rules.removed?.(room, player);
    if (!room.players.size) rooms.delete(room.code);
  }

  function expireSlots(room, time) {
    for (const player of room.players.values()) {
      if (!player.socket && time - player.disconnectedAt >= reconnectGrace) removePlayer(room, player);
    }
  }

  function welcome(socket, room, player) {
    send(socket, {
      type: 'welcome', code: room.code, id: player.id, ticket: player.ticket, mode: room.mode,
      max: capacity, ownerEpoch: room.ownerEpoch,
    });
  }

  function attach(socket, room, player, options) {
    if (player.socket && player.socket !== socket) {
      const replaced = player.socket;
      clients.delete(replaced);
      replaced.close(4001, 'replaced');
    }
    player.socket = socket;
    player.disconnectedAt = null;
    const writeSnapshot = options.format === compactSnapshots ? createSnapshotWriter() : null;
    clients.set(socket, {room, player, writeSnapshot, requiresEpoch: options.ownerEpoch === true});
    welcome(socket, room, player);
  }

  function newRoom(mode) {
    let code = fixedRoomCode;
    if (!code) {
      do code = randomBytes(5).toString('hex').toUpperCase(); while (rooms.has(code));
    }
    const rules = modes[mode];
    const room = {code, mode, rules, owner: null, ownerEpoch: 0, tick: 0, players: new Map()};
    room.broadcast = payload => {
      for (const {socket} of connected(room)) send(socket, payload);
    };
    room.game = rules.create(room);
    rooms.set(code, room);
    return room;
  }

  function drop(socket, voluntary = false) {
    const entry = clients.get(socket);
    if (!entry) return;
    const {room, player} = entry;
    clients.delete(socket);
    if (player.socket !== socket) return;
    player.socket = null;
    player.disconnectedAt = now();
    if (voluntary) removePlayer(room, player);
    if (room.owner === player.id) setOwner(room, connected(room)[0]?.id ?? null);
  }

  function receive(socket, message) {
    if (socket.readyState !== 1 || !message || typeof message !== 'object') return;
    const type = message.type;
    if (type === 'leave') {
      drop(socket, true);
      socket.close(1000, 'leave');
      return;
    }
    if (type === 'ping' && Number.isFinite(message.time)) {
      send(socket, {type: 'pong', time: message.time});
      return;
    }

    const entry = clients.get(socket);
    if (type === 'enter') {
      if (entry) return;
      if (message.version !== mapVersion || !versionPattern.test(message.version)) return fail(socket, 'room-version');
      const hasCode = message.code != null;
      if (hasCode && (typeof message.code !== 'string' || !roomCodePattern.test(message.code))) return fail(socket, 'room-unavailable');
      if (!hasCode && (typeof message.mode !== 'string' || !Object.hasOwn(modes, message.mode))) {
        return fail(socket, 'room-mode');
      }
      // The last transport can sleep when everyone disconnects. Enforce the
      // actual grace deadline on admission even if no tick ran in the interim.
      if (hasCode) {
        const target = rooms.get(message.code);
        if (target) expireSlots(target, now());
      } else if (rooms.size >= 12) {
        for (const candidate of rooms.values()) expireSlots(candidate, now());
        if (rooms.size >= 12) return fail(socket, 'room-capacity');
      }
      if (!hasCode && fixedRoomCode && rooms.has(fixedRoomCode)) return fail(socket, 'room-unavailable');
      const room = hasCode ? rooms.get(message.code) : newRoom(message.mode);
      if (!room) return fail(socket, 'room-unavailable');
      if (hasCode && message.ticket) {
        const player = [...room.players.values()].find(record => record.ticket === message.ticket);
        if (!player) return fail(socket, 'room-unavailable');
        if (!room.owner) setOwner(room, player.id);
        attach(socket, room, player, message);
        return;
      }
      if (!room.rules.joinAllowed(room)) return fail(socket, 'room-in-progress');
      if (room.players.size >= capacity) return fail(socket, 'room-full');

      const id = randomBytes(5).toString('hex');
      const name = typeof message.name === 'string'
        ? message.name.trim().replace(/[^\p{L}\p{N}_. -]/gu, '').slice(0, 24) : '';
      const player = {id, name, ticket: randomBytes(24).toString('hex'), pose: null, socket, disconnectedAt: null};
      room.players.set(id, player);
      if (!room.owner) setOwner(room, id);
      attach(socket, room, player, message);
      return;
    }
    if (!entry) return fail(socket, 'room-unavailable');
    const {room, player} = entry;
    if (type === 'pose') {
      const pose = safePose(message.pose);
      if (!pose || (player.nextPoseAt ?? 0) > now()) return;
      player.nextPoseAt = now() + 30;
      if (!room.rules.acceptPose || room.rules.acceptPose(room, player, pose, now())) {
        player.pose = pose;
        player.poseAt = now();
      }
      return;
    }
    if (type === 'start' && entry.requiresEpoch &&
        (message.ownerEpoch !== room.ownerEpoch || message.round !== room.game.round)) {
      return fail(socket, 'room-action');
    }
    const allowed = room.rules.command?.(room, player, message, now());
    if (allowed === false) fail(socket, 'room-action');
  }

  function tick() {
    const time = now();
    for (const room of rooms.values()) {
      expireSlots(room, time);
      const peers = connected(room);
      if (!peers.length) continue;
      room.rules.tick?.(room, time);
      const snapshot = {
        type: 'snapshot', tick: ++room.tick, serverTime: Math.round(time), owner: room.owner, ownerEpoch: room.ownerEpoch, mode: room.mode,
        players: peers.map(({id, name, pose}) => ({id, name, pose})),
        game: room.rules.snapshot(room, time),
      };
      let sharedPayload;
      for (const peer of peers) {
        const {socket} = peer;
        if (socket.readyState !== 1 || socket.bufferedAmount >= snapshotBackpressure) continue;
        const writeSnapshot = clients.get(socket).writeSnapshot;
        const view = room.rules.snapshotFor?.(room, peer, snapshot) ?? snapshot;
        if (writeSnapshot) socket.send(writeSnapshot(view));
        else if (view === snapshot) socket.send(sharedPayload ??= JSON.stringify(snapshot));
        else socket.send(JSON.stringify(view));
      }
    }
  }

  return {receive, drop, tick, rooms, hasClient: socket => clients.has(socket)};
}
