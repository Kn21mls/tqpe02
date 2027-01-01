import {createRoomCode, roomCodePattern} from './room-code.js';
import {compactSnapshots, createSnapshotWriter, readPoseFlags} from './room-snapshots.js';

export const roomCapacity = 12;
export const snapshotInterval = 50;
export const reconnectGrace = 20000;
const snapshotBackpressure = 4096;
const versionPattern = /^[a-f0-9]{64}$/;
const randomHex = length => Array.from(crypto.getRandomValues(new Uint8Array(length)),
  byte => byte.toString(16).padStart(2, '0')).join('');
const supportsAssignment = options => options.operatorsAssignment === true &&
  options.commandAcks === true && options.ownerEpoch === true;
const roundNumber = number => Math.round(number * 1000) / 1000;

function safePose(value) {
  if (!Array.isArray(value) || value.length !== 4 ||
      !value.every(n => Number.isFinite(n) && Math.abs(n) <= 1000)) return null;
  return value.map(roundNumber);
}

export function createRoomHub({mapVersion, modes, zoneRevision, playtestCircuit = false, playtestAssignment = false, capacity = roomCapacity, fixedRoomCode, now = () => performance.now()}) {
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
    room.nextLobbySnapshot = 0;
    room.rules.removed?.(room, player);
    if (!room.players.size) rooms.delete(room.code);
  }

  function expireSlots(room, time) {
    for (const player of room.players.values()) {
      if (!player.socket && time - player.disconnectedAt >= reconnectGrace) removePlayer(room, player);
    }
  }

  function welcome(socket, room, player, commandAcks) {
    send(socket, {
      type: 'welcome', code: room.code, id: player.id, ticket: player.ticket, mode: room.mode,
      max: room.capacity, ownerEpoch: room.ownerEpoch, commandAcks,
    });
  }

  function attach(socket, room, player, options) {
    if (player.socket && player.socket !== socket) {
      const replaced = player.socket;
      clients.delete(replaced);
      replaced.close(4001, 'replaced');
    }
    player.socket = socket;
    player.panelRepair = options.panelRepair === true;
    player.huntLid = options.huntLid === true;
    player.huntTasks = player.huntLid && player.panelRepair && options.huntTasks === true;
    if (room.mode === 'hunt') {
      player.huntSteps = player.huntTasks && options.huntSteps === true;
      player.huntSync = player.huntSteps && options.huntSync === true;
    }
    player.bodyShove = options.shove === true;
    player.bodyCarry = player.bodyShove && options.bodyCarry === true;
    player.chaosDelivery = options.chaosDelivery === true;
    if (playtestCircuit && room.mode === 'chaos') player.chaosCircuit = true;
    // Only an opted-in school can issue a shot list. Re-evaluate every
    // attachment, including a player switching devices in the waiting room.
    if (room.mode === 'operators' && (playtestAssignment || room.rules.operatorsAssignment)) {
      player.operatorsAssignment = supportsAssignment(options);
    }
    player.seekTools = options.seekTools === true;
    if (room.mode === 'seek') player.seekSearch = player.seekTools && options.seekSearch === true &&
      options.commandAcks === true && options.ownerEpoch === true;
    player.grip2 = options.grip2 === true;
    room.nextLobbySnapshot = 0;
    player.disconnectedAt = null;
    const writeSnapshot = options.format === compactSnapshots ? createSnapshotWriter() : null;
    const commandAcks = options.commandAcks === true && Number.isSafeInteger(room.game.round);
    clients.set(socket, {room, player, writeSnapshot, commandAcks, requiresEpoch: options.ownerEpoch === true});
    welcome(socket, room, player, commandAcks);
    room.rules.attached?.(room, player, now());
  }

  function newRoom(mode, options, restored) {
    let code = restored?.code ?? fixedRoomCode;
    if (!code) {
      do code = createRoomCode(); while (rooms.has(code));
    }
    const rules = modes[mode];
    const requested = options.capacity === 8 ? Math.min(8, capacity) : capacity;
    const limit = Math.min(requested, rules.capacity ?? requested);
    const room = {code, mode, rules, capacity: limit, public: !rules.privateOnly && options.public === true,
      firstCaughtLeads: options.firstCaughtLeads === true, owner: null, ownerEpoch: 0, tick: 0, players: new Map()};
    room.broadcast = (payload, accepts) => {
      for (const player of connected(room)) {
        if (!accepts || accepts(player)) send(player.socket, payload);
      }
    };
    room.game = restored?.game ?? rules.create(room);
    if (restored) {
      room.tick = restored.tick;
      room.ownerEpoch = restored.ownerEpoch + 1;
      for (const record of restored.players) {
        room.players.set(record.id, {...record, socket: null, disconnectedAt: record.disconnectedAt ?? restored.savedAt});
      }
      const restoredAt = now();
      expireSlots(room, restoredAt);
      if (!room.players.size || rules.restoreGame?.(room, restoredAt) === false) return null;
    }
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
    room.nextLobbySnapshot = 0;
    player.disconnectedAt = now();
    room.rules.disconnected?.(room, player, player.disconnectedAt);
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
      if (zoneRevision !== undefined && message.zoneRevision !== zoneRevision) return fail(socket, 'room-version');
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
      const mode = hasCode ? rooms.get(message.code)?.mode : message.mode;
      if (playtestCircuit && mode === 'chaos' && !(message.chaosCircuit === true && message.chaosDelivery === true &&
          message.commandAcks === true && message.ownerEpoch === true)) return fail(socket, 'room-playtest-version');
      if (mode === 'operators' && !supportsAssignment(message)) {
        if (playtestAssignment) return fail(socket, 'room-playtest-version');
        if (hasCode && rooms.get(message.code)?.game.operatorsWave4) return fail(socket, 'room-version');
      }
      const room = hasCode ? rooms.get(message.code) : newRoom(mode, message);
      if (!room) return fail(socket, 'room-unavailable');
      if (hasCode && message.ticket) {
        const player = [...room.players.values()].find(record => record.ticket === message.ticket);
        if (!player) return fail(socket, 'room-unavailable');
        if (room.rules.rejoinAllowed?.(room, message, player) === false) return fail(socket, 'room-in-progress');
        if (!room.owner) setOwner(room, player.id);
        attach(socket, room, player, message);
        return;
      }
      if (!room.rules.joinAllowed(room)) return fail(socket, 'room-in-progress');
      if (room.players.size >= room.capacity) return fail(socket, 'room-full');

      const id = randomHex(5);
      const name = typeof message.name === 'string'
        ? message.name.trim().replace(/[^\p{L}\p{N}_. -]/gu, '').slice(0, 24) : '';
      const player = {id, name, ticket: randomHex(24), pose: null, socket, disconnectedAt: null};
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
      const body = readPoseFlags(message.body);
      const time = now();
      const pitch = room.rules.cameraPitch && Number.isFinite(message.pitch) && Math.abs(message.pitch) <= Math.PI / 2
        ? roundNumber(message.pitch) : undefined;
      if (!room.rules.acceptPose || room.rules.acceptPose(room, player, pose, time, {body, pitch})) {
        if (!player.pose || player.body !== body || pose.some((value, index) => value !== player.pose[index])) room.lobbyDirty = true;
        player.pose = pose;
        player.body = body;
        player.poseAt = time;
        if (room.rules.cameraPitch) player.cameraPitch = pitch;
        room.rules.poseAccepted?.(room, player, time);
      }
      return;
    }
    if (!entry.commandAcks) {
      const staleStart = type === 'start' && entry.requiresEpoch &&
        (message.ownerEpoch !== room.ownerEpoch || message.round !== room.game.round);
      if (staleStart || room.rules.command?.(room, player, message, now()) === false) fail(socket, 'room-action');
      else {
        room.lobbyDirty = true;
        if (type === 'start') room.nextLobbySnapshot = 0;
      }
      return;
    }

    const {seq, round} = message;
    if (!Number.isSafeInteger(seq) || seq < 1 || !Number.isSafeInteger(round)) return fail(socket, 'room-action');
    const history = player.commandResults ??= new Map();
    const previous = history.get(seq);
    if (previous) {
      send(socket, previous.round === round ? previous : {type: 'command-ack', seq, round, accepted: false});
      return;
    }
    const stale = seq <= (player.lastCommandSeq ?? 0) || round !== room.game.round ||
      (type === 'start' && message.ownerEpoch !== room.ownerEpoch);
    if (stale) {
      send(socket, {type: 'command-ack', seq, round, accepted: false});
      return;
    }

    const accepted = room.rules.command?.(room, player, message, now()) !== false;
    if (accepted) {
      room.lobbyDirty = true;
      if (type === 'start') room.nextLobbySnapshot = 0;
    }
    const ack = {type: 'command-ack', seq, round, accepted};
    player.lastCommandSeq = seq;
    history.set(seq, ack);
    if (history.size > 64) history.delete(history.keys().next().value);
    send(socket, ack);
  }

  function tick() {
    const time = now();
    for (const room of rooms.values()) {
      expireSlots(room, time);
      const peers = connected(room);
      if (!peers.length) continue;
      const previousPhase = room.game.phase;
      room.rules.tick?.(room, time);
      const phase = room.game.phase;
      if (phase === 'wait' || phase === 'final') {
        const lobbyMoved = phase === 'wait' && room.rules.realtimeLobby && room.lobbyDirty;
        if (!lobbyMoved && phase === previousPhase && time < (room.nextLobbySnapshot ?? 0)) continue;
        room.nextLobbySnapshot = time + 500;
      }
      room.lobbyDirty = false;
      const snapshot = {
        type: 'snapshot', tick: ++room.tick, serverTime: Math.round(time), owner: room.owner, ownerEpoch: room.ownerEpoch, mode: room.mode,
        players: peers.map(({id, name, pose, body}) => ({id, name, pose, ...(pose && body !== undefined ? {body} : {})})),
        game: room.rules.snapshot(room, time),
      };
      let sharedPayload;
      for (const peer of peers) {
        const {socket} = peer;
        if (socket.readyState !== 1 || socket.bufferedAmount >= snapshotBackpressure) continue;
        const writeSnapshot = clients.get(socket).writeSnapshot;
        const view = room.rules.snapshotFor?.(room, peer, snapshot, time) ?? snapshot;
        if (writeSnapshot) socket.send(writeSnapshot(view));
        else if (view === snapshot) socket.send(sharedPayload ??= JSON.stringify(snapshot));
        else socket.send(JSON.stringify(view));
      }
      room.rules.afterSnapshot?.(room);
    }
  }

  function checkpoint(code) {
    const room = rooms.get(code);
    if (!room) return null;
    return structuredClone({
      version: mapVersion, code, mode: room.mode, capacity: room.capacity, public: room.public, firstCaughtLeads: room.firstCaughtLeads,
      savedAt: now(), tick: room.tick, ownerEpoch: room.ownerEpoch,
      game: room.rules.checkpointGame?.(room) ?? room.game,
      players: [...room.players.values()].map(({socket, ...player}) => player),
    });
  }

  function restore(saved) {
    if (!saved || saved.version !== mapVersion || !roomCodePattern.test(saved.code) ||
        !Object.hasOwn(modes, saved.mode) || (fixedRoomCode && saved.code !== fixedRoomCode) ||
        rooms.has(saved.code)) return false;
    return Boolean(newRoom(saved.mode, saved, structuredClone(saved)));
  }

  return {receive, drop, tick, rooms, checkpoint, restore, hasClient: socket => clients.has(socket)};
}
