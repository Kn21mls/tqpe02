import {Vector3} from 'three';
import {isRepairComplete} from './panel-repair.js';

export const panelHeight = .92;
export const panelReach = 1.9;
export const seekerRange = 7;
const loadingTime = 90_000;

export function createVisibility(hit) {
  const direction = new Vector3();
  return (from, to) => {
    const range = direction.subVectors(to, from).length();
    if (range <= .12) return true;
    direction.divideScalar(range);
    return !hit(from, direction, range - .09) && !hit(to, direction.negate(), range - .09);
  };
}

export function createArenaRoomRules(mode, arena, hit) {
  const isChaos = mode === 'chaos', isSeek = mode === 'seek';
  const roundTime = isChaos ? 60_000 : 90_000;
  const prepTime = isSeek ? 15_000 : isChaos ? 3_000 : 7_000;
  const visible = createVisibility(hit);
  const from = new Vector3(), to = new Vector3(), floorProbe = new Vector3();
  const down = new Vector3(0, -1, 0);
  const starts = arena.nodes.slice(0, 12);
  const stations = arena.taskNodes.map(node => node.position.clone().add(new Vector3(0, panelHeight, 0)));

  function finish(game, winner) {
    game.phase = 'final';
    game.winner = winner;
  }

  function playerPoint(target, player, height) {
    target.fromArray(player.pose);
    target.y += height;
    return target;
  }

  function begin(room, time) {
    const game = room.game;
    const peers = [...room.players.values()].filter(player => player.socket);
    if (peers.length < 2) return false;
    const previous = peers.findIndex(player => player.id === game.hunter);
    const hunter = isChaos ? null : peers[(previous + 1) % peers.length].id;
    Object.assign(game, {
      round: game.round + 1, phase: 'loading', until: time + loadingTime, hunter,
      winner: null, ready: new Set(), caught: new Set(), done: new Set(),
      roster: new Map(), blue: 0, red: 0, panelUntil: [0, 0, 0],
    });
    peers.forEach((player, index) => {
      const monster = player.id === hunter;
      const spawn = monster ? arena.hunterStart.position : starts[index].position;
      game.roster.set(player.id, {
        spawn: [...spawn, -Math.PI / 2],
        role: isChaos ? 'student' : isSeek ? (monster ? 'seeker' : 'hider') : (monster ? 'monitor' : 'student'),
        team: isChaos ? (index % 2 === 0 ? 'blue' : 'red') : null,
      });
      player.pose = null;
      player.poseAt = time;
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
      if (game.roster.size < 2 || (game.hunter && !game.roster.has(game.hunter))) return finish(game, 'abandoned');
      game.phase = 'prep';
      game.until = time + prepTime;
    }
    if (game.phase === 'prep') {
      if (time < game.until) return;
      game.phase = 'round';
      game.until = time + roundTime;
    }
    if (game.phase !== 'round') return;
    const hunter = room.players.get(game.hunter);
    if (game.hunter && !game.roster.has(game.hunter)) return finish(game, 'abandoned');
    if (isChaos) {
      const teams = new Set([...game.roster.values()].map(record => record.team));
      if (teams.size < 2) return finish(game, 'abandoned');
      if (time >= game.until) finish(game, game.blue === game.red ? 'draw' : game.blue > game.red ? 'blue' : 'red');
      return;
    }
    if (time >= game.until) return finish(game, isSeek || game.done.size === stations.length ? 'students' : 'monster');

    const targets = [...game.roster.keys()].filter(id => id !== game.hunter && !game.caught.has(id));
    if (hunter?.socket && hunter.pose) {
      playerPoint(from, hunter, 1.1);
      for (const id of targets) {
        const target = room.players.get(id);
        if (target?.socket && target.pose && from.distanceToSquared(playerPoint(to, target, 1.1)) < 1.07 ** 2 && visible(from, to)) {
          game.caught.add(id);
        }
      }
    }
    if (targets.every(id => game.caught.has(id))) finish(game, 'monster');
  }

  return {
    create: () => ({phase: 'wait', round: 0, hunter: null, roster: new Map(), ready: new Set(), caught: new Set()}),
    joinAllowed: ({game}) => game.phase === 'wait' || game.phase === 'final',
    removed({game}, player) {
      if (!game.roster.delete(player.id)) return;
      game.ready.delete(player.id);
      game.caught.delete(player.id);
      if (!['loading', 'prep', 'round'].includes(game.phase)) return;
      const opponentsRemain = isChaos
        ? new Set([...game.roster.values()].map(record => record.team)).size === 2
        : game.roster.has(game.hunter) && [...game.roster.keys()].some(id => id !== game.hunter && !game.caught.has(id));
      if (!opponentsRemain) finish(game, 'abandoned');
    },
    tick: evaluate,
    acceptPose({game}, player, pose, time) {
      if (!game.ready.has(player.id) || game.caught.has(player.id) || !['prep', 'round'].includes(game.phase)) return false;
      if (game.phase === 'prep' && (isChaos || player.id === game.hunter)) return false;
      const floor = hit(floorProbe.set(pose[0], pose[1] + .3, pose[2]), down, 1.3);
      if (!floor || !arena.contains(pose[0], pose[2], floor.point.y)) return false;
      from.fromArray(player.pose);
      to.fromArray(pose);
      const limit = .27 + 6.8 * Math.min(.35, (time - player.poseAt) / 1000);
      if (from.distanceToSquared(to) > limit ** 2) return false;
      from.y += .7;
      to.y += .7;
      return visible(from, to);
    },
    command(room, player, message, time) {
      const {game} = room;
      if (message.type === 'start' && player.id === room.owner && ['wait', 'final'].includes(game.phase)) return begin(room, time);
      if (message.round !== game.round) return false;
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
      if (message.type !== 'panel' || isSeek || game.phase !== 'round' || !player.pose ||
          game.caught.has(player.id) || player.id === game.hunter || (player.nextActionAt ?? 0) > time) return false;
      player.nextActionAt = time + 240;
      const panel = message.index;
      if (!Number.isInteger(panel) || !stations[panel]) return false;
      const near = playerPoint(from, player, 1.18);
      if (near.distanceToSquared(stations[panel]) >= panelReach ** 2 || !visible(near, stations[panel])) return false;
      if (isChaos) {
        if (game.panelUntil[panel] > time) return false;
        game[record.team]++;
        game.panelUntil[panel] = time + 5_000;
      } else {
        if (player.panelRepair && !isRepairComplete(game.round + panel, message.switches)) return false;
        game.done.add(panel);
      }
      return true;
    },
    snapshot({game}, time) {
      return {
        round: game.round, phase: game.phase, winner: game.winner, hunter: game.hunter,
        seconds: game.until && ['loading', 'prep', 'round'].includes(game.phase) ? Math.max(0, Math.ceil((game.until - time) / 1000)) : 0,
        done: isChaos ? game.panelUntil?.flatMap((until, index) => until > time ? [index] : []) ?? [] : [...(game.done ?? [])],
        blue: game.blue ?? 0, red: game.red ?? 0, caught: [...game.caught],
      };
    },
    snapshotFor({game}, self, snapshot) {
      const record = game.roster.get(self.id);
      const seeker = isSeek && self.id === game.hunter;
      const looking = seeker && self.pose && game.phase === 'round';
      let nearby = 0;
      const players = snapshot.players.map(peer => {
        const caught = game.caught.has(peer.id);
        let pose = caught ? null : peer.pose;
        if (seeker && game.phase === 'prep' && peer.id !== self.id) pose = null;
        if (looking && pose && peer.id !== self.id) {
          playerPoint(from, self, 1.15);
          playerPoint(to, peer, 1.15);
          if (from.distanceToSquared(to) <= seekerRange ** 2 && Math.abs(from.y - to.y) < 1.8) nearby++;
          if (from.distanceToSquared(to) > 20 ** 2 || !visible(from, to)) pose = null;
        }
        return {...peer, pose, role: game.roster.get(peer.id)?.role, team: game.roster.get(peer.id)?.team};
      });
      return {...snapshot, players, game: {...snapshot.game, ...record, nearby: looking ? nearby : null}};
    }
  };
}
