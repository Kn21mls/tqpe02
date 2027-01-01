import {roomSeed} from './room-code.js';
import {Vector3} from 'three';
import {createSchoolInteractions} from './room-school.js';
import {chaosBag, deliveryCrates, deliveryTeam, insideDeliveryZone} from './chaos-delivery.js';
import {createChaosCircuit, circuitOrder, legMs} from './chaos-circuit.js';
import {createRoomItems} from './room-items.js';
import {createRoomCarry} from './room-carry.js';
import {createRagdollClearance} from './ragdoll-clearance.js';
import {createRoomRps} from './room-rps.js';
import {createLobbyMimic} from './room-mimic.js';
import {createSeekProximity} from './seek-proximity.js';
import {findSeekDecoyCue, seekDecoyEar, seekDecoyHeight} from './seek-decoy-audio.js';
import {poseAirborne, poseDown, poseCarryingPeer} from './room-snapshots.js';
import {emoteIds} from './student.js';
import {isRepairComplete} from './panel-repair.js';
import {createSeekSearch, facingSeekTarget, seekWatcher} from './seek-search.js';
import {stationTask, stationStep, openStation} from './hunt-station.js';
import {huntObjective, solvesHuntObjective} from './hunt-objectives.js';
import {huntRules, huntSoundAudible, lidSecondsFor, panelCount, panelQuota, quotaFor} from './hunt-rules.js';

export const panelHeight = .92;
export const panelReach = huntRules.reach;
const loadingTime = 90_000;
const shoveReach = 1.45, shoveHeight = .55, shoveCooldown = 2000;
const shoveSpawnGrace = 4000, shoveRecoveryGrace = 3500;
const seconds = value => value * 1000;
const seekAudibleFloorDelta = 1.8;

export function createVisibility(hit) {
  const direction = new Vector3();
  return (from, to) => {
    const range = direction.subVectors(to, from).length();
    if (range <= .12) return true;
    direction.divideScalar(range);
    return !hit(from, direction, range - .09) && !hit(to, direction.negate(), range - .09);
  };
}

export function createArenaRoomRules(mode, arena, hit, layout, {playtestMimic = false, mimicRandom, playtestStations = false, playtestSearch = false, playtestCircuit = false} = {}) {
  const isChaos = mode === 'chaos', isSeek = mode === 'seek', isHunt = mode === 'hunt';
  const roundTime = isChaos ? 60_000 : isSeek ? 90_000 : seconds(huntRules.roundSeconds);
  const prepTime = isSeek ? 15_000 : isChaos ? 3_000 : seconds(huntRules.prepSeconds);
  const school = createSchoolInteractions(layout, hit);
  const huntDoorSounds = isHunt ? new Map((layout?.doors ?? []).map(door => [door.key, door.center])) : null;
  const mimic = isChaos && playtestMimic ? createLobbyMimic({
    arena, hit, visible: school.visible, covered: school.ownCover, random: mimicRandom,
  }) : null;
  const items = createRoomItems(hit, school.propMotionClear, school.ownCover, isSeek ? seekCanSeeItem : undefined,
    isHunt ? {onImpact: recordHuntImpact} : undefined);
  const circuit = isChaos && playtestCircuit ? createChaosCircuit(arena, hit, school, items) : null;
  const proximity = isSeek ? createSeekProximity() : null;
  const rpsEligible = (room, player) => (isChaos || isSeek) && room.game.phase === 'wait'
    && Boolean(player?.socket && player.pose && !school.ownCover(room.game, player.id)
      && !room.game.fallen?.has(player.id));
  const rps = createRoomRps(rpsEligible);
  const from = new Vector3(), to = new Vector3(), floorProbe = new Vector3();
  const down = new Vector3(0, -1, 0);
  const up = new Vector3(0, 1, 0);
  const starts = [];
  for (const node of arena.nodes) {
    if (starts.every(start => start.position.distanceToSquared(node.position) >= .65 ** 2)) starts.push(node);
    if (starts.length === 12) break;
  }
  const search = isSeek && playtestSearch ? createSeekSearch(school) : null;
  const stations = arena.taskNodes.map(node => node.position.clone().add(new Vector3(0, panelHeight, 0)));

  const standClear = createRagdollClearance((a, b, game) => school.bodyMotionClear(game, a, b));
  const carryFrom = new Vector3(), carryTo = new Vector3(), carryGround = new Vector3();
  const carryOffsets = [[0, 0], [.23, 0], [-.23, 0], [0, .23], [0, -.23]];
  function clearCarryPath(game, a, b, dx, dz, height, swept = false) {
    carryFrom.set(a[0] + dx, a[1] + height, a[2] + dz);
    carryTo.set(b[0] + dx, b[1] + height, b[2] + dz);
    return swept ? school.bodyMotionClear(game, carryFrom, carryTo) : school.visible(game, carryFrom, carryTo);
  }
  function carryLanding(game, point) {
    const [x, y, z] = point;
    const floor = hit(carryGround.set(x, y + .27, z), down, .55);
    if (!floor || Math.abs(floor.point.y - y) > .23 || !arena.contains(x, z, floor.point.y)) return null;
    const feet = [x, floor.point.y, z];
    for (const [dx, dz] of carryOffsets) {
      carryFrom.set(x + dx, feet[1] + .04, z + dz);
      carryTo.set(x + dx, feet[1] + eyeHeight, z + dz);
      if (!school.visible(game, carryFrom, carryTo)) return null;
    }
    return feet;
  }
  const eyeHeight = 1.62;
  const carry = createRoomCarry({
    available: game => isChaos && game.phase === 'round',
    actorEligible: (game, player) => player?.bodyCarry && shoveParticipant(game, player) &&
      ![...(game.items?.values() ?? [])].some(item => item.owner === player.id || item.grips?.has(player.id)),
    targetEligible: (game, player) => player?.bodyCarry && player.socket && game.ready.has(player.id) &&
      !game.caught.has(player.id) && Boolean(game.fallen?.get(player.id)?.shove),
    visible: (game, actor, feet) => supportedFeet(actor) && Boolean(carryLanding(game, feet)) &&
      clearCarryPath(game, actor, feet, 0, 0, .85),
    advance(game, actor, pose, oldFeet) {
      const dx = pose[0] - actor.pose[0], dz = pose[2] - actor.pose[2];
      if (Math.hypot(dx, dz) > .60 || !supportedFeet(pose)) return null;
      if (Math.hypot(dx, dz) < .001) return oldFeet;
      const feet = carryLanding(game, [oldFeet[0] + dx, oldFeet[1], oldFeet[2] + dz]);
      if (!feet || !clearCarryPath(game, pose, feet, 0, 0, .85)) return null;
      for (const [x, z] of carryOffsets) {
        if (!clearCarryPath(game, oldFeet, feet, x, z, .42, true) ||
            !clearCarryPath(game, oldFeet, feet, x, z, 1.15, true)) return null;
      }
      return feet;
    },
  });


  function lobbySpawn(room, player) {
    if (!player.lobbySpawn) {
      const used = new Set([...room.players.values()].map(peer => peer.lobbySpawn?.slice(0, 3).join(',')));
      const start = starts.find(({position}) => !used.has(position.toArray().join(','))) ?? starts[0];
      if (start) player.lobbySpawn = [...start.position, -Math.PI / 2];
    }
    return player.lobbySpawn;
  }

  function finish(game, winner, resultReason) {
    game.phase = 'final';
    game.winner = winner;
    game.resultReason = resultReason;
  }

  function playerPoint(target, player, height) {
    target.fromArray(player.pose);
    target.y += height;
    return target;
  }

  function students(game) {
    return [...game.roster.keys()].filter(id => id !== game.hunter);
  }

  function currentQuota(game) {
    return quotaFor(game.quota, game.startStudents, students(game).length, game.panels);
  }

  // A student can work a panel when it is in play, not done, within reach and in sight.
  function atPanel(game, player, panel) {
    if (!Number.isInteger(panel) || !stations[panel] || panel >= (game.panels ?? 3) || !player.pose) return false;
    const near = playerPoint(from, player, 1.18);
    return near.distanceToSquared(stations[panel]) < panelReach ** 2 && school.visible(game, near, stations[panel]);
  }

  const ear = new Vector3(), sound = new Vector3();
  function audible(game, point, radius) {
    to.fromArray(point);
    if (from.distanceToSquared(to) > radius * radius) return false;
    ear.copy(from).y += 1.35;
    sound.copy(to).y += .16;
    return huntSoundAudible(from, to, radius, school.visible(game, ear, sound));
  }

  function heardStudents(room, hunter, time) {
    const {game} = room;
    playerPoint(from, hunter, 0);
    const points = [];
    for (const id of students(game)) {
      const player = room.players.get(id);
      if (!player?.socket || game.caught.has(id) || !player.noisePos) continue;
      if (time - (player.noiseAt ?? -Infinity) > seconds(huntRules.listenLookback)) continue;
      if (audible(game, player.noisePos, Math.min(huntRules.listenRadius, player.noiseRadius ?? huntRules.listenRadius))) {
        points.push(player.noisePos.slice(0, 3));
      }
    }
    for (const cue of game.impacts ?? []) {
      if (time - cue.at > seconds(huntRules.listenLookback)) continue;
      if (audible(game, cue.point, cue.radius)) points.push(cue.point.slice());
    }
    return points;
  }

  function recordHuntImpact({game}, point, speed, time) {
    if (game.phase !== 'round' || speed < 2.2) return;
    const impacts = game.impacts ??= [];
    // The room simulates the contact; no client position or student identity
    // is accepted here. Keep recent cues bounded across all thrown props.
    const previous = impacts.at(-1);
    if (previous && time - previous.at < 300 && Math.hypot(...point.map((x, i) => x - previous.point[i])) < 1) return;
    impacts.push({point: point.slice(), at: time, radius: Math.min(huntRules.listenRadius, 3 + speed * .8)});
    if (impacts.length > 6) impacts.shift();
  }

  function makeNoise(player, position, time, radius) {
    player.noiseAt = time;
    player.noisePos = position.slice(0, 3);
    player.noiseRadius = radius;
  }

  // Keep pose-bearing events and snapshots on the same Seek visibility rule.
  function seekCanSeePose(game, viewer, subjectId, pose) {
    if (game.seekSearch && viewer.id !== subjectId) {
      if (seekWatcher(game, viewer.id)) return subjectId === game.hunter && game.phase === 'round';
      if (viewer.id === game.hunter) {
        if (game.phase !== 'round' || !viewer.pose || !pose || !facingSeekTarget(viewer.pose, pose, .22)) return false;
        playerPoint(from, viewer, 1.15);
        to.fromArray(pose).y += 1.15;
        return from.distanceToSquared(to) <= 20 ** 2 && school.bodyMotionClear(game, from, to);
      }
    }
    if (!isSeek || viewer.id !== game.hunter || viewer.id === subjectId) return true;
    if (game.phase === 'prep') return false;
    if (game.phase !== 'round') return true;
    if (!viewer.pose || !pose) return false;
    playerPoint(from, viewer, 1.15);
    to.fromArray(pose).y += 1.15;
    return from.distanceToSquared(to) <= 20 ** 2 && school.visible(game, from, to);
  }

  function seekCanSeeItem(room, viewer, item) {
    const {game} = room;
    if (seekWatcher(game, viewer.id)) return false;
    if (game.seekSearch && viewer.id === game.hunter && (game.phase !== 'round' ||
        !viewer.pose || !item.p || !facingSeekTarget(viewer.pose, item.p, .22))) return false;
    if (viewer.id !== game.hunter || !['prep','round'].includes(game.phase)) return true;
    if (game.phase === 'prep' || !viewer.pose || !Array.isArray(item.p)) return false;
    if (item.owner && item.owner !== viewer.id) {
      const actor = room.players.get(item.owner);
      if (!actor?.socket || game.caught.has(actor.id) || school.ownCover(game, actor.id) ||
          !seekCanSeePose(game, viewer, actor.id, actor.pose)) return false;
    }
    playerPoint(from, viewer, 1.15);
    to.fromArray(item.p);
    return from.distanceToSquared(to) <= 20 ** 2 && school.visible(game, from, to);
  }

  function broadcastBody(room, player, event) {
    const {game} = room;
    room.broadcast?.(event, viewer => !isSeek || viewer.id === player.id ||
      (!game.caught.has(player.id) && !school.ownCover(game, player.id) &&
        seekCanSeePose(game, viewer, player.id, player.pose)));
  }

  function canShove(game, actor, time) {
    // Never knock down a lobby guest or a teammate, and do not send a forced
    // fall to older clients that cannot start their local body from authority.
    return isChaos && game.phase === 'round' && Number.isFinite(game.until) &&
      time >= game.until - (game.chaosCircuit ? legMs : roundTime) + shoveSpawnGrace && time < game.until &&
      shoveParticipant(game, actor) && !carry.carrying(game, actor.id) && time >= (actor.nextShoveAt ?? 0);
  }

  function shoveParticipant(game, player) {
    return Boolean(player?.socket && player.bodyShove && player.pose && game.ready.has(player.id) &&
      game.roster.get(player.id)?.team && !game.caught.has(player.id) && !game.fallen?.has(player.id) &&
      !(player.body & poseAirborne) && !school.ownCover(game, player.id));
  }

  function canReceiveShove(game, actor, target, time) {
    if (actor === target || !shoveParticipant(game, target) || time < (target.shoveProtectedUntil ?? 0) ||
        time < (target.nextFallAt ?? 0) ||
        game.roster.get(actor.id).team === game.roster.get(target.id).team) return false;
    const [x, y, z, yaw] = actor.pose;
    const [tx, ty, tz] = target.pose;
    const dx = tx - x, dz = tz - z, length = Math.hypot(dx, dz);
    if (length < .25 || length > shoveReach || Math.abs(ty - y) > shoveHeight) return false;
    return (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) >= length * .5;
  }

  function supportedFeet(pose) {
    const [x, y, z] = pose;
    const floor = hit(floorProbe.set(x, y + .20, z), down, .44);
    return floor && Math.abs(floor.point.y - y) <= .20 && arena.contains(x, z, floor.point.y);
  }

  function shove(room, actor, message, time) {
    const {game} = room;
    if (typeof message.target !== 'string' || !canShove(game, actor, time)) return false;
    const target = room.players.get(message.target);
    if (!canReceiveShove(game, actor, target, time) ||
        !supportedFeet(actor.pose) || !supportedFeet(target.pose)) return false;
    const origin = playerPoint(from, actor, 1.04);
    const position = playerPoint(to, target, 1.04);
    if (!school.visible(game, origin, position)) return false;
    // Direction, magnitude, pose and yaw all come from accepted authority data.
    const dx = position.x - origin.x, dz = position.z - origin.z;
    const scale = 1.4 / Math.hypot(dx, dz);
    const force = {by: actor.id, impulse: [dx * scale, .52, dz * scale]};
    if (!fallDown(room, target, {}, time, force)) return false;
    actor.nextShoveAt = time + shoveCooldown;
    return true;
  }

  // A fall is short and authority-bound: the room freezes position updates, tells
  // everyone to tumble the model, and accepts a stand-up only in a free capsule
  // near the place the player went down.
  function fallDown(room, player, message, time, shove = null) {
    const {game} = room;
    if (game.fallen?.has(player.id) || !player.pose || (player.nextFallAt ?? 0) > time || game.caught.has(player.id)) return false;
    if (game.phase !== 'wait' && game.phase !== 'prep' && game.phase !== 'round') return false;
    carry.clearPlayer(game, player.id);
    if (isHunt) player.lid = null;
    if (school.ownCover(game, player.id)) school.release(game, player, time);
    items.release(game, player.id, time, room);
    const fall = {at: time, until: time + 1200, feet: player.pose.slice(0, 3), yaw: Number.isFinite(message.yaw) ? message.yaw : player.pose[3]};
    if (shove) fall.shove = shove;
    (game.fallen ??= new Map()).set(player.id, fall);
    player.nextFallAt = time + 1500;
    player.poseAt = time;
    broadcastBody(room, player, {type: 'event', action: 'fall', from: player.id, at: time, feet: fall.feet, yaw: fall.yaw,
      ...(shove ? {cause: 'shove', ...shove} : {})});
    return true;
  }

  function standUp(room, player, message, time) {
    const {game} = room;
    const fall = game.fallen?.get(player.id);
    if (!fall || carry.carriedBy(game, player.id) || time + 100 < fall.until) return false;
    const pose = message.pose;
    if (!Array.isArray(pose) || pose.length !== 4 || !pose.every(Number.isFinite)) return false;
    const [x, y, z, yaw] = pose;
    if (Math.hypot(x - fall.feet[0], z - fall.feet[2]) > 3.5) return false;
    const floor = hit(floorProbe.set(x, y + .3, z), down, 1.1);
    if (!floor || Math.abs(floor.point.y - y) > .35 || !arena.contains(x, z, floor.point.y)) return false;
    // A clear centre alone does not protect the shoulders beside a table or door.
    if (!standClear(x, floor.point.y, z, game)) return false;
    from.fromArray(fall.feet).y += 1.2;
    to.set(x, floor.point.y + 1.2, z);
    if (!school.visible(game, from, to)) return false;
    game.fallen.delete(player.id);
    carry.clearPlayer(game, player.id);
    player.pose = [x, floor.point.y, z, yaw];
    player.body = 0;
    if (isChaos && fall.shove) player.shoveProtectedUntil = time + shoveRecoveryGrace;
    player.poseAt = time;
    broadcastBody(room, player, {type: 'event', action: 'stand', from: player.id, pose: player.pose.slice()});
    return true;
  }

  // Each team runs the same route independently; the authority uses its
  // existing reach and line-of-sight rules for every checkpoint.
  function relayTarget(game, team) {
    if (!game.chaosRelay || !['blue', 'red'].includes(team)) return null;
    const offset = Math.floor(game.round / 2) - 1;
    return (offset + game[team]) % game.panels;
  }

  let deliveryRoute;
  function findDelivery() {
    if (deliveryRoute !== undefined) return deliveryRoute;
    deliveryRoute = null;
    const origin = starts[0]?.position;
    if (!origin || stations.length < 2) return null;
    const candidates = arena.nodes.filter(({position}) => {
      const d = origin.distanceToSquared(position);
      return d >= 1.25 ** 2 && d <= 4.5 ** 2 && Math.abs(position.y - origin.y) < .28 &&
        !hit(from.set(position.x, position.y + .06, position.z), up, .50);
    }).map(({position}) => position);
    // Goal is an existing numbered panel. Start and finish stay on one level.
    for (const blue of candidates) {
      const red = candidates.find(pos => {
        const d = pos.distanceToSquared(blue);
        return d >= .85 ** 2 && d <= 1.4 ** 2;
      });
      if (!red) continue;
      const panel = stations.findIndex((pos, index) => index < 3 && Math.abs(pos.y - panelHeight - blue.y) < .30 &&
        [blue, red].every(source => source.distanceToSquared(pos) > 5 ** 2 &&
          source.distanceToSquared(pos) <= 19 ** 2));
      if (panel < 0) continue;
      const asCrate = pos => [pos.x, pos.y + .18, pos.z];
      deliveryRoute = {panel, blue: asCrate(blue), red: asCrate(red)};
      break;
    }
    return deliveryRoute;
  }

  function armDecoy(game, player, time) {
    if (game.phase !== 'round' || time >= game.until - 3200 || player.id === game.hunter ||
        !game.ready.has(player.id) || game.caught.has(player.id) || !player.pose ||
        player.seekDecoyRound === game.round || (player.nextSeekDecoyAt ?? 0) > time ||
        school.ownCover(game, player.id)) return false;
    player.nextSeekDecoyAt = time + 400;
    playerPoint(from, player, .8);
    // Use a nearby map position that can plausibly be reached with a short
    // toss, not a hidden player's current or future position.
    const [x, y, z, yaw] = player.pose;
    let source = null, bestScore = -Infinity;
    const forwardX = -Math.sin(yaw), forwardZ = -Math.cos(yaw);
    for (const {position} of arena.nodes) {
      const dx = position.x - x, dz = position.z - z;
      const distance = dx * dx + dz * dz;
      if (distance < 2.5 ** 2 || distance > 5.5 ** 2 || Math.abs(position.y - y) > .35) continue;
      const reach = Math.sqrt(distance);
      const alignment = (forwardX * dx + forwardZ * dz) / reach;
      // Prefer the aimed corridor over a further point off to one side.
      const score = alignment * 22 + reach;
      if (alignment < .65 || score <= bestScore) continue;
      if (!school.visible(game, from, to.set(position.x, position.y + .8, position.z))) continue;
      source = [position.x, position.y + seekDecoyHeight, position.z];
      bestScore = score;
    }
    if (!source) return false;
    player.seekDecoyRound = game.round;
    (game.seekDecoys ??= new Map()).set(player.id, {source, at: time + 3000});
    return true;
  }

  function tickDecoys(room, time) {
    const {game} = room;
    if (!game.seekDecoys?.size) return;
    if (game.phase !== 'round') { game.seekDecoys.clear(); return; }
    const seeker = room.players.get(game.hunter);
    for (const [id, {source, at}] of game.seekDecoys) {
      if (at > time) continue;
      game.seekDecoys.delete(id);
      if (!seeker?.socket || !seeker.pose || time - at > 1000 ||
          Math.abs(seeker.pose[1] - (source[1] - seekDecoyHeight)) >= seekAudibleFloorDelta) continue;
      const cue = findSeekDecoyCue(arena, playerPoint(from, seeker, seekDecoyEar), to.fromArray(source),
        (a, b) => school.visible(game, a, b));
      if (!cue) continue;
      if (game.seekSearch && game.seekPulse?.origin && at >= game.seekPulse.start && at <= game.seekPulse.ends) game.seekPulse.knock = true;
      room.broadcast({type: 'event', action: 'seek-decoy', round: game.round, ...cue},
        recipient => recipient.id === seeker.id);
    }
  }

  function begin(room, time) {
    const game = room.game;
    const peers = [...room.players.values()].filter(player => player.socket);
    if (peers.length < 2 || peers.length > starts.length) return false;
    const previous = peers.findIndex(player => player.id === game.hunter);
    const next = (previous + 1) % peers.length;
    let hunter = isChaos ? null : peers[next].id;
    if (isSeek) {
      // Round-robin only breaks ties between players who have sought equally
      // often. A player's count stays with their reconnect slot, not the host.
      let turns = peers[next].seekTurns ?? 0;
      for (let offset = 1; offset < peers.length; offset++) {
        const candidate = peers[(next + offset) % peers.length];
        const count = candidate.seekTurns ?? 0;
        if (count >= turns) continue;
        hunter = candidate.id;
        turns = count;
      }
    }
    // Room option «Первый пойманный водит»: the first student caught last round hunts next.
    if (isHunt && room.firstCaughtLeads && peers.some(player => player.id === game.firstCaught)) hunter = game.firstCaught;
    const studentCount = peers.length - (hunter ? 1 : 0);
    const contest = circuit?.plan(room.code, game.round + 1);
    if (circuit && (!contest || contest.court.starts.length < peers.length ||
        !peers.every(p => p.chaosDelivery && p.chaosCircuit))) return false;
    const panels = contest ? 0 : isHunt ? panelCount(studentCount, stations.length) : Math.min(3, stations.length);
    const route = isChaos && !contest && peers.every(peer => peer.chaosDelivery) ? findDelivery() : null;
    const trial = isChaos && !contest ? chaosBag(room.code, game.round + 1, game.chaosTrial, Boolean(route)) : null;
    Object.assign(game, {
      round: game.round + 1, phase: 'loading', until: time + loadingTime, hunter,
      winner: null, resultReason: null, ready: new Set(), caught: new Set(), done: new Set(),
      roster: new Map(), blue: 0, red: 0, panelUntil: [0, 0, 0],
      huntOpenLids: isHunt ? new Set() : null,
      // Local LAN opt-in. Mixed or deployed rooms retain the existing v1 contract.
      huntSteps: isHunt && playtestStations && peers.every(peer => peer.id === hunter || peer.huntSteps)
        ? {seed: (roomSeed(room.code) + game.round + 1) >>> 0, states: {},
          ...(peers.every(peer => peer.id === hunter || peer.huntSync) ? {sync:true} : {})} : null,
      huntTaskSet: isHunt && peers.every(peer => peer.id === hunter || peer.huntTasks) ? 1 : 0,
      chaosRelay: trial?.kind === 'relay' && panels >= 2,
      chaosTrial: trial,
      chaosCircuit: contest,
      chaosDelivery: trial?.kind === 'delivery' ? route : null,
      seekTools: isSeek && peers.every(peer => peer.seekTools),
      ...(search ? {seekSearch: peers.every(peer => peer.seekSearch), seekPulse: null, seekNext: 0} : {}),
      panels, quota: isHunt ? panelQuota(panels, studentCount) : panels, startStudents: studentCount,
      firstCaught: null, sparks: [], markUntil: 0, heard: null, impacts: isHunt ? [] : null,
      witnessed: new Map(), captures: new Map(), lastAttackAt: null,
      fallen: new Map(), carry: null, seekDecoys: null, seekInspection: null,
    });
    school.reset(game);
    if (contest) circuit.reset(game, time);
    else items.reset(game);
    if (game.chaosDelivery) for (const [team, id] of Object.entries(deliveryCrates)) {
      items.seedTrialItem(game, id, game.chaosDelivery[team], time);
    }
    const entrants = contest ? circuitOrder(peers,game.round-1) : peers;
    entrants.forEach((player, index) => {
      const monster = player.id === hunter;
      const spawn = monster ? arena.hunterStart.position : starts[index].position;
      game.roster.set(player.id, {
        spawn: contest ? contest.court.starts[index] : [...spawn, -Math.PI / 2],
        role: isChaos ? 'student' : isSeek ? (monster ? 'seeker' : 'hider') : (monster ? 'monitor' : 'student'),
        team: isChaos ? ((index + (contest ? game.round - 1 : 0)) % 2 === 0 ? 'blue' : 'red') : null,
      });
      player.pose = null;
      player.body = undefined;
      player.poseAt = time;
      Object.assign(player, {lid: null, rushUntil: 0, nextRushAt: 0, nextListenAt: 0, nextMarkAt: 0, nextSparkAt: 0,
        noiseAt: -Infinity, noisePos: null, noiseRadius: 0, nextShoveAt: 0, shoveProtectedUntil: 0, nextCarryOfferAt: 0});
    });
    return true;
  }

  function evaluate(room, time) {
    const game = room.game;
    if (game.phase === 'loading') {
      const loading = [...game.roster.keys()].some(id => !game.ready.has(id));
      if (loading && time < game.until) return;
      for (const id of [...game.roster.keys()]) {
        if (!game.ready.has(id)) game.roster.delete(id);
      }
      if (game.roster.size < 2 || (game.hunter && !game.roster.has(game.hunter))) return finish(game, 'abandoned', 'not-ready');
      if (game.chaosCircuit) {
        // Rebalance only before the whistle when a slow peer missed loading.
        let i = game.round - 1;
        for (const record of game.roster.values()) record.team = i++ % 2 === 0 ? 'blue' : 'red';
      }
      game.phase = 'prep';
      game.until = time + prepTime;
    }
    if (game.phase === 'prep') {
      if (time < game.until) return;
      game.phase = 'round';
      game.until = time + (game.chaosCircuit ? legMs : roundTime);
      if (isSeek && game.roster.has(game.hunter)) {
        const seeker = room.players.get(game.hunter);
        if (seeker) seeker.seekTurns = (seeker.seekTurns ?? 0) + 1;
      }
    }
    if (game.phase !== 'round') return;
    const hunter = room.players.get(game.hunter);
    if (game.hunter && !game.roster.has(game.hunter)) return finish(game, 'abandoned', 'not-enough-players');
    if (isChaos) {
      const teams = new Set([...game.roster.values()].map(record => record.team));
      if (teams.size < 2) return finish(game, 'abandoned', 'not-enough-players');
      if (time >= game.until) finish(game, game.blue === game.red ? 'draw' : game.blue > game.red ? 'blue' : 'red', 'time');
      return;
    }
    if (isHunt) {
      game.sparks = (game.sparks ?? []).filter(spark => spark.until > time);
      // «Свет включён»: the quota wins at once, the clock only decides an unfinished round.
      if (game.done.size >= currentQuota(game)) return finish(game, 'students', 'quota');
      if (time >= game.until) return finish(game, 'monster', 'time');
    } else if (time >= game.until) return finish(game, 'students', 'time');

    const targets = students(game).filter(id => !game.caught.has(id));
    if (hunter?.socket && hunter.pose && !(game.seekSearch && game.fallen?.has(hunter.id))) {
      playerPoint(from, hunter, 1.1);
      for (const id of targets) {
        const target = room.players.get(id);
        if (!target?.socket || !target.pose) continue;
        const cover = school.ownCover(game, id);
        if (cover) {
          if (!isHunt || !game.witnessed?.has(id) || time - game.witnessed.get(id) < 1000) continue;
          to.copy(school.coverEntry(game, id)).y += 1.1;
        } else playerPoint(to, target, 1.1);
        if (from.distanceToSquared(to) >= huntRules.catchDistance ** 2) continue;
        if (game.seekSearch) {
          if (!facingSeekTarget(hunter.pose, target.pose, .52) || !school.bodyMotionClear(game, from, to)) continue;
          retireHider(room, target, time);
          continue;
        }
        if (!school.visible(game, from, to)) continue;
        game.caught.add(id);
        game.firstCaught ??= id;
        if (target.lid) target.lid = null;
        if (isHunt) {
          game.lastAttackAt = time;
          (game.captures ??= new Map()).set(id, {at: time, hunter: hunter.pose.slice(0, 3), target: target.pose.slice(0, 3), cover});
          if (cover) school.release(game, target, time);
          game.witnessed?.delete(id);
        }
      }
    }
    if (targets.every(id => game.caught.has(id))) finish(game, 'monster', 'all-caught');
  }

  function retireHider(room, player, time) {
    const {game} = room;
    game.caught.add(player.id);
    game.firstCaught ??= player.id;
    game.fallen?.delete(player.id);
    game.seekDecoys?.delete(player.id);
    search.forget(game, player.id);
    school.release(game, player, time);
    items.release(game, player.id, time, room);
  }

  function witnessedEntry(game, hunter, student, time) {
    if (!hunter?.socket || !hunter.pose || time - (hunter.poseAt ?? 0) > 500) return false;
    playerPoint(from, hunter, 1.46);
    playerPoint(to, student, 1.46);
    const dx = to.x - from.x, dz = to.z - from.z;
    const distance = Math.hypot(dx, dz);
    const yaw = hunter.pose[3];
    if (from.distanceToSquared(to) > 18 ** 2 ||
        (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) < Math.cos(50 * Math.PI / 180) * distance) return false;
    return school.visible(game, from, to);
  }

  function speedLimit(game, player, time) {
    if (carry.carrying(game, player.id)) return 2.8;
    if (!isHunt || player.id !== game.hunter) return 6.8;
    // The Hall Monitor walks at one steady pace; «Рывок» briefly lifts it. 15 % slack for jitter.
    const rushing = (player.rushUntil ?? 0) + 300 > time;
    return (rushing ? huntRules.rushSpeed : huntRules.hunterSpeed) * 1.15;
  }

  function sparkAtPanel(game, player, panel, time) {
    player.nextSparkAt = time + 600;
    game.sparks.push({index: panel, until: time + seconds(huntRules.sparkMark)});
    makeNoise(player, stations[panel].toArray(), time, huntRules.sparkNoise);
  }

  function lidMature(lid, time) {
    return time - lid.since >= seconds(lid.duration ?? huntRules.lidSeconds) - 150;
  }

  function huntCommand(room, player, message, time) {
    const {game} = room;
    const type = message.type;
    const caught = game.caught.has(player.id);
    const isHunter = player.id === game.hunter;
    if (type === 'mark') {
      // D-003: a caught student lights up the Hall Monitor for the living.
      if (!caught || (player.nextMarkAt ?? 0) > time) return false;
      player.nextMarkAt = time + seconds(huntRules.markCooldown);
      game.markUntil = time + seconds(huntRules.markSeconds);
      return true;
    }
    if (caught || !player.pose) return false;
    if (type === 'rush') {
      if (!isHunter || (player.nextRushAt ?? 0) > time) return false;
      player.rushUntil = time + seconds(huntRules.rushSeconds);
      player.nextRushAt = time + seconds(huntRules.rushCooldown);
      return true;
    }
    if (type === 'listen') {
      if (!isHunter || (player.nextListenAt ?? 0) > time) return false;
      player.nextListenAt = time + seconds(huntRules.listenCooldown);
      game.heard = {until: time + seconds(huntRules.listenReveal), points: heardStudents(room, player, time)};
      return true;
    }
    if (isHunter || !game.ready.has(player.id) || school.ownCover(game, player.id)) return false;
    const panel = message.index;
    // A command can arrive after the deadline but before the next room tick.
    if (time >= game.until) return false;
    const sharedLids = game.huntOpenLids;
    const steps = game.huntSteps;
    if (type === 'lid-ready' || type === 'lid-cancel') {
      if (!sharedLids || !player.huntLid || player.lid?.index !== panel) return false;
      if (type === 'lid-cancel') {
        player.lid = null;
        return true;
      }
      if (game.done.has(panel) || !game.ready.has(player.id) || school.ownCover(game, player.id) ||
          !atPanel(game, player, panel) || !lidMature(player.lid, time)) return false;
      if (steps && !sharedLids.has(panel)) {
        steps.states[panel] = openStation(stationTask(steps.seed, panel), time);
      }
      sharedLids.add(panel);
      player.lid = null;
      return true;
    }
    if (type === 'lid') {
      if (game.done.has(panel) || (steps && sharedLids.has(panel)) || !atPanel(game, player, panel)) return false;
      const together = students(game).some(id => {
        const peer = room.players.get(id);
        return id !== player.id && peer?.socket && game.ready.has(id) && !game.caught.has(id) &&
          !game.fallen?.has(id) && !school.ownCover(game, id) && atPanel(game, peer, panel);
      });
      // Classmates help start the lid; the agreed duration is fixed for this
      // attempt so a helper moving away later cannot invalidate a valid action.
      player.lid = {index: panel, since: time, duration: lidSecondsFor(together)};
      makeNoise(player, stations[panel].toArray(), time, huntRules.lidNoise);
      return true;
    }
    if (type === 'panel' && steps) {
      if (!player.huntSteps || !Number.isInteger(panel) || !sharedLids.has(panel)) return false;
      const state = steps.states[panel];
      if (!state ||
          !Number.isInteger(message.revision) || message.revision < 0 || game.done.has(panel) || message.switches !== undefined ||
          !atPanel(game, player, panel)) return false;
      const task = stationTask(steps.seed, panel, state.stage, null, steps.sync);
      const next = stationStep(task, state, message.input, time, player.id, message.revision);
      if (!next) return false;
      if (next.stage === task.stages) {
        game.done.add(panel);
        sharedLids.delete(panel);
        delete steps.states[panel];
        for (const peer of room.players.values()) if (peer.lid?.index === panel) peer.lid = null;
      } else {
        steps.states[panel] = next;
        if (next.miss) sparkAtPanel(game, player, panel, time);
      }
      return true;
    }
    if (type === 'spark') {
      if (steps || game.done.has(panel)) return false;
      if ((!sharedLids?.has(panel) && player.lid?.index !== panel) || (player.nextSparkAt ?? 0) > time || !atPanel(game, player, panel)) return false;
      sparkAtPanel(game, player, panel, time);
      return true;
    }
    return null;
  }

  return {
    create: () => ({phase: 'wait', round: 0, hunter: null, roster: new Map(), ready: new Set(), caught: new Set(), fallen: new Map()}),
    realtimeLobby: isChaos || isSeek,
    joinAllowed: ({game}) => game.phase === 'wait' || game.phase === 'final',
    // Do not displace a supported player mid-round with an incompatible client.
    rejoinAllowed: ({game}, options, player) => game.phase === 'wait' || game.phase === 'final' ||
      ((!game.chaosCircuit || (options.chaosCircuit === true && options.chaosDelivery === true &&
        options.commandAcks === true && options.ownerEpoch === true)) &&
        (!game.chaosDelivery || options.chaosDelivery === true) && (!game.seekTools || options.seekTools === true) &&
        (!game.seekSearch || (options.seekSearch === true && options.commandAcks === true && options.ownerEpoch === true)) &&
        (game.huntTaskSet !== 1 || player.id === game.hunter ||
          (options.huntTasks === true && options.huntLid === true && options.panelRepair === true &&
            (!game.huntSteps || (options.huntSteps === true && (!game.huntSteps.sync || options.huntSync === true)))))),
    attached(room, player, time) {
      if (isHunt) player.lid = null;
      // A fresh socket has none of the previous page's local grip inputs
      // or Rapier state, even when it supports the same protocol.
      if (room.game.items && [...room.game.items.values()].some(item =>
        item.coast?.owner === player.id || item.grips?.has(player.id) ||
        (room.game.chaosCircuit && item.trial && item.owner === player.id)))
        items.release(room.game, player.id, time, room);
      if (!player.bodyCarry) carry.clearPlayer(room.game, player.id);
      // A replacement can be an older cached client. It cannot animate and
      // clear an existing forced fall, so keep its accepted feet and recover.
      if (player.bodyShove || !room.game.fallen?.get(player.id)?.shove) return;
      room.game.fallen.delete(player.id);
      player.body = 0;
      player.poseAt = time;
      player.shoveProtectedUntil = time + shoveRecoveryGrace;
      if (player.pose) broadcastBody(room, player, {type: 'event', action: 'stand', from: player.id, pose: player.pose.slice()});
    },
    disconnected(room, player, time) {
      if (room.game.seekSearch) search.forget(room.game, player.id);
      if (isHunt) player.lid = null;
      const {game} = room;
      carry.clearPlayer(game, player.id);
      rps.release(game, player.id);
      school.release(game, player, time);
      items.release(game, player.id, time, room);
      game.fallen?.delete(player.id);
      game.witnessed?.delete(player.id);
      game.seekDecoys?.delete(player.id);
    },
    removed(room, player) {
      const {game} = room;
      if (game.seekSearch) search.forget(game, player.id);
      carry.clearPlayer(game, player.id);
      rps.release(game, player.id);
      // Expiring a restored ticket can remove a cover holder without a live disconnect.
      // There is no player at the cover to animate opening it now.
      school.release(game, player);
      items.release(game, player.id, Number.MAX_SAFE_INTEGER, room);
      game.fallen?.delete(player.id);
      if (!game.roster.delete(player.id)) return;
      game.ready.delete(player.id);
      game.caught.delete(player.id);
      game.witnessed?.delete(player.id);
      game.captures?.delete(player.id);
      game.seekDecoys?.delete(player.id);
      if (!['loading', 'prep', 'round'].includes(game.phase)) return;
      const opponentsRemain = isChaos
        ? new Set([...game.roster.values()].map(record => record.team)).size === 2
        : game.roster.has(game.hunter) && [...game.roster.keys()].some(id => id !== game.hunter && !game.caught.has(id));
      if (!opponentsRemain) finish(game, 'abandoned', 'not-enough-players');
    },
    tick(room, time) {
      items.tick(room, time);
      if (room.game.chaosCircuit) circuit.tick(room, time);
      evaluate(room, time);
      if (isSeek) tickDecoys(room, time);
      carry.maintain(room, time);
      if (room.game.seekSearch) search.tick(room, time);
      else proximity?.tick(room, time, school.coverEntry);
      rps.tick(room, time);
      mimic?.tick(room, time);
    },
    acceptPose(room, player, pose, time) {
      const {game} = room;
      if (game.seekSearch && game.phase === 'round' && time >= game.until) return false;
      if (game.fallen?.has(player.id)) return false;
      if (school.ownCover(game, player.id)) return false;
      if (game.phase === 'wait' && (isChaos || isSeek)) {
        const start = player.pose ?? lobbySpawn(room, player);
        if (!start) return false;
        const floor = hit(floorProbe.set(pose[0], pose[1] + .3, pose[2]), down, 1.45);
        if (!floor) return false;
        const elapsed = player.pose ? Math.min(.65, Math.max(0, (time - player.poseAt) / 1000)) : 0;
        const reach = .38 + elapsed * 6;
        if (from.fromArray(start).distanceToSquared(to.fromArray(pose)) > reach ** 2) return false;
        if (arena.zoneStep && !arena.zoneStep(start, pose, floor.point.y)) return false;
        from.y += .65;
        to.y += .65;
        if (!school.bodyMotionClear(game, from, to)) return false;
        items.motion(room, player, pose, time);
        return true;
      }
      if (!game.ready.has(player.id) || game.caught.has(player.id) || !['prep', 'round'].includes(game.phase)) return false;
      if (game.phase === 'prep' && (isChaos || player.id === game.hunter)) return false;
      const floor = hit(floorProbe.set(pose[0], pose[1] + .3, pose[2]), down, 1.3);
      if (!floor || !arena.contains(pose[0], pose[2], floor.point.y)) return false;
      from.fromArray(player.pose);
      to.fromArray(pose);
      const elapsed = Math.min(.35, (time - player.poseAt) / 1000);
      const limit = .27 + speedLimit(game, player, time) * elapsed;
      if (from.distanceToSquared(to) > limit ** 2) return false;
      if (arena.zoneStep && !arena.zoneStep(player.pose, pose, floor.point.y)) return false;
      from.y += .7;
      to.y += .7;
      if (!school.bodyMotionClear(game, from, to)) return false;
      // Listen reports actual accepted footsteps, not client candidates outside collision.
      if (isHunt && game.phase === 'round' && player.id !== game.hunter && elapsed > 0 &&
          Math.hypot(to.x - from.x, to.z - from.z) / elapsed > 3.4) {
        makeNoise(player, pose, time, huntRules.listenRadius);
      }
      if (isHunt && player.lid && !atPanel(game, {pose}, player.lid.index)) player.lid = null;
      carry.follow(room, player, pose, time);
      if (game.seekSearch) search.moved(game, player, pose, time);
      items.motion(room, player, pose, time);
      return true;
    },
    command(room, player, message, time) {
      const {game} = room;
      if (message.type === 'start' && player.id === room.owner && ['wait', 'final'].includes(game.phase)) return begin(room, time);
      if (message.round !== game.round) return false;
      if (game.seekSearch) {
        if (seekWatcher(game, player.id) || game.phase === 'final' ||
            (game.phase === 'loading' && message.type !== 'ready') ||
            (game.phase === 'prep' && player.id === game.hunter) ||
            (game.phase === 'round' && time >= game.until)) return false;
        if (message.type === 'seek-listen' || message.type === 'seek-hold')
          return search.command(room, player, message.type, time);
      }
      if (message.type === 'rps') return rps.command(room, player, message, time);
      if (message.type === 'fall') return fallDown(room, player, message, time);
      if (message.type === 'stand') return standUp(room, player, message, time);
      if (message.type === 'shove') return shove(room, player, message, time);
      if (message.type === 'carry') return carry.command(room, player, message, time);
      // A fallen player has no movement and has released their held props and
      // cover. Delay new world actions until a stand is accepted by authority.
      if (game.fallen?.has(player.id) || carry.carrying(game, player.id)) return false;
      if (message.type === 'seek-decoy') return isSeek && game.seekTools && armDecoy(game, player, time);
      if (message.type === 'seek-inspect') {
        if (!isSeek || !game.seekTools || game.phase !== 'round' || time >= game.until || game.hunter !== player.id ||
            !game.ready.has(player.id) || (player.nextSeekInspectAt ?? 0) > time) return false;
        player.nextSeekInspectAt = time + 850;
        const searched = school.inspect(game, player, message.key, time);
        if (!searched) return false;
        // Keep the seeker's deliberate action separate from hider entry/exit
        // motion, which must never identify an anonymously occupied cover.
        game.seekInspection = {by: player.id, key: message.key, until: searched.until};
        const target = room.players.get(searched.occupant);
        const found = Boolean(target?.socket && game.ready.has(target.id) && !game.caught.has(target.id));
        if (found && game.seekSearch) {
          retireHider(room, target, time);
          // Last valid inspection wins even if the next simulation tick
          // falls beyond the search deadline.
          if (students(game).every(id => game.caught.has(id))) finish(game, 'monster', 'all-caught');
        } else if (found) {
          game.caught.add(target.id);
          game.firstCaught ??= target.id;
          school.release(game, target, time);
        }
        room.broadcast({type: 'event', action: 'seek-inspect', round: game.round, found}, viewer => viewer.id === player.id);
        return true;
      }
      if (game.phase === 'wait' && (isChaos || isSeek) && message.type === 'emote') {
        if (!player.pose || school.ownCover(game, player.id) || !emoteIds.includes(message.emote) || (player.nextEmoteAt ?? 0) > time) return false;
        player.nextEmoteAt = time + 450;
        room.broadcast({type: 'event', action: 'emote', from: player.id, emote: message.emote});
        mimic?.observe(room, player, message.emote, time);
        return true;
      }
      const lobby = game.phase === 'wait' && (isChaos || isSeek);
      const playing = game.ready.has(player.id) && !game.caught.has(player.id) &&
        (game.phase === 'round' || (game.phase === 'prep' && !isChaos && player.id !== game.hunter));
      const team = message.type === 'item' ? deliveryTeam(message.id) : null;
      if (game.chaosCircuit && message.type === 'item' &&
          (message.lap !== game.chaosCircuit.lap || time >= game.until)) return false;
      if (typeof message.id === 'string' && message.id.startsWith('chaos-crate:') && !team) return false;
      const itemAllowed = !school.ownCover(game, player.id) && (lobby || (playing && player.id !== game.hunter));
      if (team && game.chaosCircuit) return circuit.command(room, player, message, time, itemAllowed);
      if (team && (!game.chaosDelivery || !isChaos || !itemAllowed ||
          game.phase !== 'round' || time >= game.until || !player.chaosDelivery)) return false;
      const heldCrate = team && message.action === 'drop' && game.items?.get(message.id)?.owner === player.id &&
        game.items.get(message.id).state === 'held';
      const interaction = items.command(room, player, message, time, itemAllowed);
      if (interaction !== null) {
        if (interaction && heldCrate && game.roster.get(player.id)?.team === team) {
          const route = game.chaosDelivery, target = stations[route.panel];
          const position = game.items.get(message.id).p;
          if (insideDeliveryZone(position, target) && atPanel(game, player, route.panel) &&
              school.visible(game, from.fromArray(position), target)) {
            game[team]++;
            items.seedTrialItem(game, message.id, route[team], time);
          }
        }
        return interaction;
      }
      const hidingAllowed = lobby || (playing && player.id !== game.hunter);
      const schoolInteraction = school.command(game, player, message, time, message.type === 'door' ? lobby || playing : hidingAllowed, room.players);
      if (schoolInteraction !== null) {
        if (schoolInteraction && (isSeek || isHunt || game.chaosCircuit) && message.type === 'cover-enter') items.release(game, player.id, time, room);
        if (schoolInteraction && game.seekSearch && message.type === 'cover-leave')
          game.seekPulse?.muted?.delete(player.id);
        if (schoolInteraction && isHunt && game.phase === 'round') {
          if (message.type === 'cover-enter') {
            player.lid = null;
            game.witnessed?.delete(player.id);
            if (witnessedEntry(game, room.players.get(game.hunter), player, time)) (game.witnessed ??= new Map()).set(player.id, time);
          } else if (message.type === 'cover-leave') game.witnessed?.delete(player.id);
          else if (message.type === 'door' && player.id !== game.hunter) {
            const source = huntDoorSounds?.get(message.key);
            if (source) makeNoise(player, source, time, huntRules.doorNoise);
          }
        }
        return schoolInteraction;
      }
      const record = game.roster.get(player.id);
      if (!record) return false;
      if (message.type === 'ready' && game.phase === 'loading') {
        if (!game.ready.has(player.id)) {
          game.ready.add(player.id);
          player.pose = record.spawn.slice();
          player.poseAt = time;
        }
        return true;
      }
      if (game.phase !== 'round') return false;
      if (isHunt) {
        const handled = huntCommand(room, player, message, time);
        if (handled !== null) return handled;
      }
      if (message.type !== 'panel' || isSeek || game.chaosCircuit || !player.pose ||
          game.caught.has(player.id) || player.id === game.hunter || (player.nextActionAt ?? 0) > time) return false;
      player.nextActionAt = time + 240;
      const panel = message.index;
      if (!atPanel(game, player, panel)) return false;
      if (isChaos) {
        if (game.chaosDelivery) return false;
        if (game.chaosRelay) {
          if (!game.ready.has(player.id) || school.ownCover(game, player.id) || relayTarget(game, record.team) !== panel) return false;
        } else if (game.panelUntil[panel] > time) return false;
        game[record.team]++;
        if (!game.chaosRelay) game.panelUntil[panel] = time + 5_000;
        return true;
      }
      if (game.done.has(panel) || !game.ready.has(player.id) || school.ownCover(game, player.id)) return false;
      if (player.huntLid && !game.huntOpenLids?.has(panel)) {
        // Two steps: the lid has to stay open long enough, faster with a second student at the panel.
        if (player.lid?.index !== panel) return false;
        if (!lidMature(player.lid, time)) return false;
      }
      if (game.huntTaskSet === 1) {
        // A legacy client restored into the same slot cannot waive an active objective.
        if (!player.huntTasks || !game.ready.has(player.id) || school.ownCover(game, player.id) ||
            !solvesHuntObjective(huntObjective(game.round, panel), message.switches)) return false;
      } else if (player.panelRepair && !isRepairComplete(game.round + panel, message.switches)) return false;
      game.done.add(panel);
      game.huntOpenLids?.delete(panel);
      player.lid = null;
      return true;
    },
    snapshot({game}, time) {
      return {
        ...school.snapshot(game),
        ...items.snapshot(game),
        round: game.round, phase: game.phase, winner: game.winner, hunter: game.hunter,
        ...(isHunt && game.huntTaskSet === 1 ? {huntTaskSet: 1} : {}),
        ...(game.phase === 'final' && game.resultReason ? {resultReason: game.resultReason} : {}),
        seconds: game.until && ['loading', 'prep', 'round'].includes(game.phase) ? Math.max(0, Math.ceil((game.until - time) / 1000)) : 0,
        done: isChaos ? game.panelUntil?.flatMap((until, index) => until > time ? [index] : []) ?? [] : [...(game.done ?? [])],
        blue: game.blue ?? 0, red: game.red ?? 0, caught: [...game.caught],
        ...(!isSeek && game.roster?.size ? {panels: game.panels ?? 3} : {}),
        ...(isHunt && game.roster?.size ? {
          quota: currentQuota(game),
          sparks: (game.sparks ?? []).filter(spark => spark.until > time).map(spark => spark.index),
        } : {}),
      };
    },
    afterSnapshot({game}) { items.clearSteps(game); },
    snapshotFor(room, self, snapshot) {
      const {game} = room;
      const time = snapshot.serverTime;
      const record = game.roster.get(self.id);
      const seeker = isSeek && self.id === game.hunter;
      const watcher = seekWatcher(game, self.id);
      const players = snapshot.players.map(peer => {
        const caught = game.caught.has(peer.id);
        const fallen = game.fallen?.get(peer.id);
        let pose = caught || school.ownCover(game, peer.id) ? null
          : fallen ? [...fallen.feet, fallen.yaw] : peer.pose;
        if (pose && !seekCanSeePose(game, self, peer.id, pose)) pose = null;
        const {body, ...player} = peer;
        const flags = fallen && !caught ? poseDown : carry.carrying(game, peer.id) ? (body ?? 0) | poseCarryingPeer : body;
        return {...player, pose, ...(pose && flags !== undefined ? {body: flags} : {}),
          role: game.roster.get(peer.id)?.role, team: game.roster.get(peer.id)?.team};
      });
      const extra = {...school.forPlayer(game, self, time), ...carry.view(room, self, time)};
      const visibleItems = isSeek && (seeker || watcher) ? snapshot.game.items?.filter(item => seekCanSeeItem(room, self, item))
        : snapshot.game.items;
      if (self.grip2) extra.grip2 = true;
      if (visibleItems) extra.items = items.withGrips(game, self, players, visibleItems, time);
      if (game.seekSearch) {
        search.view(game, self, time, extra);
        if (watcher || seeker) extra.items ??= [];
        if (watcher || (seeker && game.phase !== 'round')) {
          extra.doorsOpen = [];
          extra.schoolRevision = -1;
        }
        if (watcher) {
          extra.seekWatching = true;
          delete extra.busyCovers;
          delete extra.coverMotions;
        }
      }
      const checkpoint = relayTarget(game, record?.team);
      if (game.chaosCircuit) extra.chaosCircuit = circuit.view(game,self,time);
      if (checkpoint !== null) {
        // Reuse the disabled-panel view so older clients can still play.
        extra.done = Array.from({length: game.panels}, (_, i) => i).filter(i => i !== checkpoint);
        extra.chaosCheckpoint = checkpoint;
      }
      if (game.chaosDelivery) {
        extra.chaosDelivery = game.chaosDelivery.panel;
        extra.done = Array.from({length: game.panels}, (_, i) => i).filter(i => i !== extra.chaosDelivery);
      }
      if (canShove(game, self, time)) {
        extra.shoveAvailable = true;
        extra.shoveTargets = [...room.players.values()].filter(target =>
          canReceiveShove(game, self, target, time)).map(target => target.id);
      }
      const ownFall = game.fallen?.get(self.id);
      // Explicit null advertises support for acknowledged self recovery. This
      // private field is never shared with other players, including Seek.
      extra.myFall = ownFall && !ownFall.shove && !game.caught.has(self.id)
        ? {at: ownFall.at, feet: ownFall.feet, yaw: ownFall.yaw} : null;
      if (ownFall?.shove) {
        const {at, feet, yaw, shove} = ownFall;
        extra.myShove = {at, feet, yaw, ...shove};
      }
      const replay = mimic?.view(room, self, time);
      if (replay) extra.mimic = replay;
      // This opt-in capability is identical for every lobby participant;
      // it does not indicate whether a cue rolled or who witnessed one.
      if (mimic && game.phase === 'wait') extra.mimicMotion = true;
      if (rpsEligible(room, self)) {
        extra.rpsAvailable = true;
        const duel = rps.view(room, self, time);
        if (duel) extra.rps = duel;
      }
      if (isSeek && game.seekTools && record?.role === 'hider' && game.phase === 'round' && game.ready.has(self.id)) {
        const armed = game.seekDecoys?.get(self.id);
        if (armed && armed.at > time) extra.seekKnockSeconds = Math.ceil((armed.at - time)/1000);
        extra.seekDecoy = self.seekDecoyRound !== game.round && !game.caught.has(self.id) &&
          !ownFall && !school.ownCover(game, self.id) && time < game.until - 3200;
      }
      const monitor = isHunt && self.id === game.hunter;
      if (seeker || monitor) delete extra.busyCovers;
      if (monitor && extra.coverMotions) {
        // Nearby animation is not evidence of an entry the Monitor actually
        // saw. Only a current, witnessed occupant can reveal their cover's motion.
        const witnessed = new Set();
        for (const id of game.witnessed?.keys() ?? []) {
          const key = school.ownCover(game, id);
          if (key) witnessed.add(key);
        }
        const motions = extra.coverMotions.filter(([key]) => witnessed.has(key));
        if (motions.length) extra.coverMotions = motions;
        else delete extra.coverMotions;
      }
      if (seeker) {
        const inspected = game.seekInspection;
        delete extra.coverMotions;
        if (game.seekTools && game.phase === 'round' && game.ready.has(self.id)) extra.seekInspect = true;
        if (inspected?.by === self.id && inspected.until > time) extra.coverMotions = [[inspected.key, inspected.until]];
      }
      if (self.id === game.hunter && game.lastAttackAt != null && time <= game.lastAttackAt + 1000) {
        extra.attackAt = game.lastAttackAt;
      }
      const capture = game.captures?.get(self.id);
      if (capture && time <= capture.at + 1500) extra.capture = capture;
      if ((isChaos || isSeek) && game.phase === 'wait') extra.lobbySpawn = lobbySpawn(room, self);
      if (isHunt && record && game.phase === 'round') {
        const left = until => Math.max(0, Math.ceil(((until ?? 0) - time) / 1000));
        if (self.id === game.hunter) {
          extra.rush = left(self.nextRushAt);
          extra.listen = left(self.nextListenAt);
          if (game.heard?.until > time) extra.heard = game.heard.points;
        } else if (game.caught.has(self.id)) {
          extra.mark = left(self.nextMarkAt);
        } else {
          if (game.huntOpenLids) extra.openLids = [...game.huntOpenLids];
          if (game.huntSteps) extra.huntSteps = game.huntSteps;
          if (self.lid && !game.done.has(self.lid.index)) {
            extra.lidHold = {index: self.lid.index, seconds: self.lid.duration ?? huntRules.lidSeconds};
          }
          if (game.markUntil > time) {
            extra.marked = school.ownCover(game, game.hunter) ? null : room.players.get(game.hunter)?.pose ?? null;
          }
        }
      }
      return {...snapshot, players, game: {...snapshot.game, ...record,
        nearby: game.seekSearch ? null : proximity?.forPlayer(room, self.id) ?? null, ...extra}};
    }
  };
}
