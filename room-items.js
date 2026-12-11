import {Vector3} from 'three';

// Authoritative ownership and motion for school props. Clients run the Rapier bodies,
// but only the owner the server granted may move a prop; a second grab is refused,
// and thrown props are stepped here so both transports agree on where they land.
export const itemLimit = 24;
const grabReach = 3.4;
const carryReach = 5;
const throwReach = 5;
const throwSpeed = 8;
const coordinateLimit = 1000;
const gravity = -9.81;
const flightLifetime = 8000;
const idle = Object.freeze({owner: null, state: 'idle'});

function finite(values) {
  return values.every(value => Number.isFinite(value) && Math.abs(value) <= coordinateLimit);
}

function safePose(value) {
  if (!Array.isArray(value) || value.length !== 7 || !finite(value)) return null;
  const length = Math.hypot(value[3], value[4], value[5], value[6]);
  if (length < .5) return null;
  const scale = 1 / length;
  return {
    p: [value[0], value[1], value[2]],
    q: [value[3] * scale, value[4] * scale, value[5] * scale, value[6] * scale],
  };
}

function safeVelocity(value) {
  return Array.isArray(value) && value.length === 3 && finite(value) ? value.slice() : null;
}

export function createRoomItems(hit, visible, ownCover) {
  const origin = new Vector3(), heading = new Vector3(), down = new Vector3(0, -1, 0);
  const sweepFrom = new Vector3(), sweepTo = new Vector3(), sweep = new Vector3();
  const fresh = () => new Map();
  const table = game => game.items ??= fresh();

  function chest(player, out) {
    out.fromArray(player.pose);
    out.y += 1.2;
    return out;
  }

  function near(player, point, reach) {
    chest(player, origin);
    heading.fromArray(point);
    return origin.distanceToSquared(heading) <= reach ** 2;
  }

  function notify(room, payload) {
    room.broadcast?.({type: 'event', ...payload});
  }

  function reject(room, player, id, reason) {
    room.broadcast?.({type: 'event', action: 'item-reject', from: player.id, id, reason},
      recipient => recipient.id === player.id);
  }

  function crossesPeer(room, player, item, point) {
    const [x, y, z] = item.p, dx = point[0] - x, dz = point[2] - z;
    const lengthSquared = dx * dx + dz * dz;
    if (lengthSquared <= 1e-8 || !room.players) return false;
    // Cheap authority check against accepted peer centres, independent of
    // renderer jitter. This is a minimum keep-out area, not an OBB of the prop.
    const radius = /^(leather|sofa)/.test(item.id) ? .67 : .55;
    const limit = radius * radius;
    for (const peer of room.players.values()) {
      if (peer.id === player.id || !peer.socket || !peer.pose || ownCover?.(room.game, peer.id) ||
          room.game.caught?.has(peer.id)) continue;
      const [px, py, pz] = peer.pose;
      if (py > Math.max(y, point[1]) + .33 || py + 1.20 < Math.min(y, point[1])) continue;
      const ox = x - px, oz = z - pz;
      const dot = ox * dx + oz * dz;
      const startSquared = ox * ox + oz * oz;
      if (startSquared < limit && dot >= 0) continue; // allow a clone already touching the prop to escape
      const t = Math.max(0, Math.min(1, -dot / lengthSquared));
      if ((ox + t * dx) ** 2 + (oz + t * dz) ** 2 < limit) return true;
    }
    return false;
  }

  function heavyPath(room, player, item, point) {
    if (item.state !== 'push') return true;
    if (Math.abs(point[1] - item.p[1]) > .60 || crossesPeer(room, player, item, point)) return false;
    sweepFrom.fromArray(item.p);
    sweepTo.fromArray(point);
    if (sweepFrom.distanceToSquared(sweepTo) <= .003 ** 2) return true;
    // Owner Rapier has compound shapes. Authority separately sweeps the
    // accepted centre against static collision and the current door state.
    if (visible) return visible(room.game, sweepFrom, sweepTo);
    sweep.subVectors(sweepTo, sweepFrom);
    const distance = sweep.length();
    return !hit(sweepFrom, sweep.divideScalar(distance), Math.max(0, distance - .002));
  }

  function blocked(room, player, item, time) {
    settle(item, time);
    notify(room, {action: 'item', id: item.id, owner: null, state: 'idle', p: item.p, q: item.q});
    reject(room, player, item.id, 'blocked');
    return false;
  }

  function settle(item, time, position = item.p) {
    Object.assign(item, idle, {p: position.slice(), since: time, v: null});
    return item;
  }

  // Releases whatever the player holds, keeping the last accepted pose.
  function release(game, playerId, time) {
    let changed = false;
    for (const item of table(game).values()) {
      if (item.owner !== playerId) continue;
      settle(item, time);
      changed = true;
    }
    return changed;
  }

  // A new round starts from the untouched map: every moved prop and throw is dropped.
  function reset(game) {
    game.items = fresh();
    game.itemReset = (game.itemReset ?? 0) + 1;
  }

  function command(room, player, message, time, allowed) {
    if (message.type !== 'item') return null;
    if (!allowed || !player.pose) return false;
    const items = table(room.game);
    const id = message.id;
    if (typeof id !== 'string' || !id || id.length > 120) return false;
    const pose = safePose(message.pose);
    if (!pose) return false;
    const action = message.action;
    const item = items.get(id);

    if (action === 'grab') {
      if (room.game.school?.occupants.has('under:' + id)) {
        reject(room, player, id, 'busy');
        return false;
      }
      if ([...items.values()].some(other => other.id !== id && other.owner === player.id)) {
        reject(room, player, id, 'owner');
        return false;
      }
      if (item?.owner && item.owner !== player.id) {
        reject(room, player, id, 'busy');
        return false;
      }
      if (!item && items.size >= itemLimit) {
        reject(room, player, id, 'limit');
        return false;
      }
      if (!near(player, item?.p ?? pose.p, grabReach)) {
        reject(room, player, id, 'reach');
        return false;
      }
      const next = item ?? {id};
      const heavy = next.heavy ?? (next.state === 'push' || message.heavy === true);
      if (next.owner === player.id) return true; // repeated grabs cannot change the active grip
      Object.assign(next, {id, heavy, owner: player.id, state: heavy ? 'push' : 'held', p: item?.p ?? pose.p, q: item?.q ?? pose.q,
        since: time, stepAt: time});
      items.set(id, next);
      notify(room, {action: 'item', id, owner: player.id, state: next.state, p: next.p, q: next.q});
      return true;
    }
    if (!item || item.owner !== player.id) {
      reject(room, player, id, 'owner');
      return false;
    }
    if (action === 'hold') {
      if (!near(player, pose.p, carryReach)) {
        settle(item, time);
        reject(room, player, id, 'reach');
        return false;
      }
      if (!heavyPath(room, player, item, pose.p)) return blocked(room, player, item, time);
      Object.assign(item, {p: pose.p, q: pose.q, since: time});
      notify(room, {action: 'item', id, owner: player.id, state: item.state, p: pose.p, q: pose.q});
      return true;
    }
    if (action === 'drop') {
      if (!near(player, pose.p, carryReach)) {
        settle(item, time);
        reject(room, player, id, 'reach');
        return false;
      }
      if (!heavyPath(room, player, item, pose.p)) return blocked(room, player, item, time);
      settle(item, time, pose.p);
      item.q = pose.q;
      notify(room, {action: 'item', id, owner: null, state: 'idle', p: item.p, q: item.q});
      return true;
    }
    if (action === 'throw') {
      const v = safeVelocity(message.velocity);
      if (item.state === 'push' || !v || Math.hypot(v[0], v[1], v[2]) > throwSpeed || !near(player, pose.p, throwReach)) {
        reject(room, player, id, 'throw');
        return false;
      }
      Object.assign(item, {owner: null, state: 'flying', p: pose.p, q: pose.q, v, since: time, stepAt: time});
      notify(room, {action: 'item', id, owner: null, state: 'flying', p: pose.p, q: pose.q, v});
      return true;
    }
    return false;
  }

  function tick(room, time) {
    const items = room.game.items;
    if (!items?.size) return;
    for (const item of items.values()) {
      if (item.state !== 'flying') continue;
      const dt = Math.min(Math.max((time - (item.stepAt ?? time)) / 1000, .02), .12);
      item.stepAt = time;
      const v = item.v ?? [0, 0, 0];
      v[1] += gravity * dt;
      heading.fromArray(v);
      const distance = heading.length() * dt;
      let position = item.p, landed = false;
      if (distance > .0001) {
        origin.fromArray(item.p);
        const contact = hit(origin, heading.normalize(), distance + .04);
        if (contact) {
          position = [origin.x + heading.x * Math.max(0, contact.distance - .03),
            origin.y + heading.y * Math.max(0, contact.distance - .03),
            origin.z + heading.z * Math.max(0, contact.distance - .03)];
          landed = true;
        } else {
          position = [item.p[0] + v[0] * dt, item.p[1] + v[1] * dt, item.p[2] + v[2] * dt];
        }
      }
      if (!landed) {
        const ground = hit(origin.set(position[0], position[1], position[2]), down, 2.2);
        if (ground && position[1] - ground.point.y < .12 && v[1] <= .4) {
          position = [position[0], ground.point.y + .06, position[2]];
          landed = true;
        }
      }
      item.p = position;
      item.v = v;
      if (landed || time - item.since > flightLifetime || position[1] < -40) {
        settle(item, time, position);
        notify(room, {action: 'item', id: item.id, owner: null, state: 'idle', p: item.p, q: item.q});
      } else if (time - (item.notifyAt ?? 0) >= 100) {
        // Ten events per second keep a flight smooth without flooding the socket.
        item.notifyAt = time;
        notify(room, {action: 'item', id: item.id, owner: null, state: 'flying', p: item.p, q: item.q});
      }
    }
  }

  function snapshot(game) {
    const items = game.items;
    return {
      itemReset: game.itemReset ?? 0,
      ...(items?.size ? {
        items: [...items.values()].map(({id, p, q, owner, state}) => ({id, p, q, owner, state})),
      } : {}),
    };
  }

  return {reset, release, command, tick, snapshot};
}
