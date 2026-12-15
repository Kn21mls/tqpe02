import {Vector3} from 'three';
import {deliveryCrates} from './chaos-delivery.js';

// LAN preview: two 45-second legs share a team score. The existing item
// authority owns both props; the circuit never accepts a client "hit".
export const legMs = 45000;
const holdLimit = 12000;
const serveLimit = 18000; // swapping hands cannot keep a crate away forever
const idleLimit = 7000;
const radius = 1.35;
const ids = Object.values(deliveryCrates);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const down = new Vector3(0,-1,0);

function hash(code) {
  let seed = 2166136261;
  for (const c of code) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
  return seed >>> 0;
}

// Keep the two front runners equally far from the packs; rotate the
// remaining slots so a third guest isn't always on the same side.
export function circuitOrder(peers, round) {
  const order = peers.slice(), n = peers.length;
  if (n % 2) return order.slice(round % n).concat(order.slice(0,round % n));
  if (n > 2) {
    const p = 1 + round % (n - 1);
    [order[1],order[p]] = [order[p],order[1]];
  }
  if (round % 2) order.reverse();
  return order;
}

// Find a compact court in the *authoritative* data, not in a loaded mesh.
// If the map changes and no clear lane remains, fail closed rather than
// silently running a panel match. No world coordinates are hard-coded.
export function circuitCourts(arena, hit, school) {
  const origin = arena.nodes[0]?.position;
  if (!origin) return [];
  const empty = {};
  const a = new Vector3(), b = new Vector3();
  const courts = [];
  for (const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    const point = (x,z) => [origin.x + dx*x - dz*z, origin.y, origin.z + dz*x + dx*z];
    const pads = [point(2.5, -1), point(2.5, 1)];
    const clear = ([x,y,z]) => {
      if (!arena.contains(x,z,y)) return false;
      const floor = hit(a.set(x,y+.2,z),down,.26);
      if (!floor || Math.abs(floor.point.y - y) > .035) return false;
      return school.bodyMotionClear(empty,a.set(x,y+.04,z),b.set(x,y+1.7,z));
    };
    const starts = [];
    for (const [x,z] of [[0,.5],[0,1.5],[-1,.5],[-1,1.5],[0,2.5],[-1,2.5],[1,2.5],[1,1.5]]) {
      if (starts.length === 12) break;
      const pair = [point(x,-z),point(x,z)];
      if (pair.every(clear)) starts.push(...pair.map(p => [...p,Math.atan2(-dx,-dz)]));
    }
    if (starts.length < 2 || !pads.every(clear)) continue;
    for (const side of [-1,1]) {
      const goal = point(7,side);
      if (!clear(goal) || !Array.from({length: 12}, (_,i) => {
        const angle = i * Math.PI / 6;
        return clear(point(7 + radius*Math.cos(angle), side + radius*Math.sin(angle)));
      }).every(Boolean)) continue;
      if (!pads.every(pad => {
        for (let i=0; i<=10; i++) {
          const f = i/10;
          if (!arena.contains(pad[0]+(goal[0]-pad[0])*f,pad[2]+(goal[2]-pad[2])*f,pad[1])) return false;
        }
        for (const height of [.2,1.25,1.64]) {
          a.fromArray(pad).y += height;
          b.fromArray(goal).y += height;
          if (!school.bodyMotionClear(empty,a,b)) return false;
        }
        return true;
      })) continue;
      courts.push({goal,starts,pads:pads.map(([x,y,z]) => [x,y+.16,z])});
    }
    if (courts.length >= 2) break;
  }
  return courts;
}

export function createChaosCircuit(arena, hit, school, items) {
  let courts;
  const origin = arena.nodes[0]?.position.toArray();
  const a = new Vector3(), b = new Vector3();
  function plan(code, round) {
    courts ??= circuitCourts(arena, hit, school);
    if (!courts.length) return null;
    const seed = hash(code);
    const lane = ((seed >>> 1) + round - 1) % courts.length;
    return {lap:1, kind:seed & 1 ? 'toss' : 'intercept', court:courts[lane],
      next:courts[(lane + 1) % courts.length], stats:new Map()};
  }

  function serve(game, index, time) {
    items.seedTrialItem(game, ids[index], game.chaosCircuit.court.pads[index], time);
  }

  function reset(game, time) {
    items.reset(game);
    for (let i=0; i<ids.length; i++) serve(game, i, time);
  }

  function result(state, id) {
    if (!state.stats.has(id)) state.stats.set(id,{points:0,assists:0});
    return state.stats.get(id);
  }

  // Temporary transport failures keep the player's slot. A permanent leave
  // changes the handicap, not the identities or scores of either side.
  function outnumbered(game, id) {
    const team = game.roster.get(id)?.team;
    if (!team) return false;
    let difference = 0;
    for (const record of game.roster.values()) difference += record.team === team ? 1 : -1;
    return difference < 0;
  }

  function award(room, index, player, points, assist, time) {
    const {game} = room, state = game.chaosCircuit;
    const team = game.roster.get(player)?.team;
    if (!team || time >= game.until || game.phase !== 'round') return;
    game[team] += points;
    result(state, player).points += points;
    if (assist) result(state, assist).assists++;
    serve(game,index,time);
  }

  function inside(p, origin) {
    return distance(p, origin) <= 12 && p[1] >= origin[1] - .02 &&
      p[1] < origin[1] + 5 && arena.contains(p[0],p[2],origin[1]);
  }

  function command(room, player, message, time, allowed) {
    const {game} = room, state = game.chaosCircuit;
    if (!allowed || !player.recoveryWave4 || !player.chaosDelivery || game.phase !== 'round' ||
        time >= game.until || message.lap !== state.lap || !game.roster.has(player.id)) return false;
    const index = ids.indexOf(message.id);
    const item = game.items.get(message.id);
    if (index < 0 || !item?.trial || time >= item.resetAt || (item.owner && time >= item.expires)) return false;
    const own = item.owner === player.id && item.state === 'held';
    const {goal} = state.court;
    const action = message.action;
    if (action === 'throw' && (!Array.isArray(message.velocity) || message.velocity.length !== 3 ||
        !message.velocity.every(Number.isFinite) || Math.hypot(...message.velocity) > 7.01)) return false;
    if (!items.command(room,player,message,time,true)) return false;
    if (action === 'grab' && !own) {
      item.resetAt ??= time + serveLimit;
      item.expires = Math.min(item.resetAt, time + holdLimit);
      item.take = item.p;
      const pass = item.pass;
      item.assist = pass && time <= pass.until && pass.id !== player.id &&
        game.roster.get(pass.id)?.team === game.roster.get(player.id).team ? pass.id : null;
      item.intercept = Boolean(item.previousTeam && item.previousTeam !== game.roster.get(player.id).team);
      item.previousTeam = game.roster.get(player.id).team;
      item.pass = null;
      item.shot = null;
    }
    if (action === 'throw' && own) {
      item.shot = {id:player.id, launch:item.p, last:item.p, clear:true};
    }
    if (action === 'drop' && own && state.kind === 'intercept') {
      const d = distance(item.p,goal);
      const delivered = d <= radius && Math.abs(item.p[1]-goal[1]) <= 2 &&
        distance(player.pose,goal) <= 2.6 && Math.abs(player.pose[1]-goal[1]) <= .35 &&
        school.bodyMotionClear(game,a.fromArray(player.pose).setY(player.pose[1]+1),b.fromArray(goal).setY(goal[1]+.3)) &&
        school.bodyMotionClear(game,a.fromArray(item.p),b);
      if (delivered) {
        const assist = item.assist && distance(item.take, item.p) >= 1 ? item.assist : null;
        const bonus = assist || item.intercept || outnumbered(game, player.id);
        award(room,index,player.id,bonus ? 2 : 1,assist,time);
      } else if (distance(item.take,goal) - d >= 1) {
        item.pass = {id:player.id, until:time+4000};
      }
    }
    return true;
  }

  // Called after the normal authoritative throw step. Require actual travel,
  // an unobstructed trajectory and a floor hit, never an airborne near miss.
  function tick(room, time) {
    const {game} = room, state = game.chaosCircuit;
    if (game.phase !== 'round') return;
    if (time >= game.until) {
      if (state.lap === 1 && time < game.until + legMs) {
        state.lap = 2;
        state.kind = state.kind === 'toss' ? 'intercept' : 'toss';
        state.court = state.next;
        game.until += legMs;
        reset(game,time);
      } else items.reset(game);
      return;
    }
    const {goal} = state.court;
    for (let i=0; i<ids.length; i++) {
      const item = game.items.get(ids[i]);
      if (!item) { serve(game,i,time); continue; }
      if (!inside(item.p,origin) || time >= item.resetAt || (item.owner && time >= item.expires)) {
        if (item.owner) {
          const owner = item.owner;
          items.release(game,owner,time,room);
          room.broadcast?.({type:'event',action:'item-reject',from:owner,id:item.id,reason:'blocked'}, p => p.id === owner);
        }
        serve(game,i,time);
        continue;
      }
      const shot = item.shot;
      if (shot) {
        shot.clear &&= school.bodyMotionClear(game,a.fromArray(shot.last),b.fromArray(item.p));
        shot.last = item.p;
        if (item.state === 'idle') {
          item.shot = null;
          const range = distance(shot.launch,goal);
          const landed = distance(item.p,goal) <= radius && Math.abs(item.p[1]-goal[1]) <= .16;
          if (state.kind === 'toss' && shot.clear && landed && range >= 2.4 &&
              distance(item.p,shot.launch) >= 1.5 && school.bodyMotionClear(game,
                a.fromArray(item.p), b.fromArray(goal).setY(goal[1]+.08))) {
            award(room,i,shot.id,range >= 4 ? 3 : 2,null,time);
            continue;
          }
        }
      }
      if (item.state === 'idle' && time - item.since > idleLimit && distance(item.p,state.court.pads[i]) > .08)
        serve(game,i,time);
    }
  }

  function view(game, self, time) {
    const state = game.chaosCircuit;
    const mine = ids.map(id => game.items?.get(id)).find(item => item?.owner === self.id);
    return {kind:state.kind,lap:state.lap,goal:state.court.goal,
      ...(outnumbered(game, self.id) ? {soloBonus:true} : {}),
      ...(state.stats.get(self.id) ?? {points:0,assists:0}),
      ...(mine ? {lease:Math.max(0,Math.ceil((mine.expires-time)/1000))} : {})};
  }

  return {plan,reset,command,tick,view};
}
