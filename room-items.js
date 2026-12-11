import {Quaternion, Vector3} from 'three';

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
const maxGripCrew = 3;
const gripSpeed = 1.45;
const gripKeepReach = 2.25;
const stepExpiry = 235;
const locationBound = 1.8;
const coastDuration = 500;
const coastTravel = .24;
const coastHeight = .08;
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

export function createRoomItems(hit, visible, ownCover, canReceiveItem, {onImpact, gripPhase = phase => ['wait','prep','round'].includes(phase)} = {}) {
  const origin = new Vector3(), heading = new Vector3(), down = new Vector3(0, -1, 0);
  const sweepFrom = new Vector3(), sweepTo = new Vector3(), sweep = new Vector3();
  const anchor = new Vector3(), eye = new Vector3(), rotation = new Quaternion();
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
    room.broadcast?.({type: 'event', ...payload}, canReceiveItem
      ? receiver => canReceiveItem(room, receiver, payload) : undefined);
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
    if (item.state !== 'push' && !item.coast) return true;
    if (Math.abs(point[1] - item.p[1]) > .60 || crossesPeer(room, player, item, point)) return false;
    sweepFrom.fromArray(item.p);
    sweepTo.fromArray(point);
    if (sweepFrom.distanceToSquared(sweepTo) <= .003 ** 2) return true;
    // Owner Rapier has compound shapes. Authority separately sweeps the
    // accepted centre against static collision and the current door state.
    const ignorePropId = item.grips || item.coast ? item.id : undefined;
    if (visible) return visible(room.game, sweepFrom, sweepTo, ignorePropId);
    sweep.subVectors(sweepTo, sweepFrom);
    const distance = sweep.length();
    return !hit(sweepFrom, sweep.divideScalar(distance), Math.max(0, distance - .002), ignorePropId);
  }

  function report(room, item) {
    notify(room, {action:'item', id:item.id, owner:item.owner, state:item.state, p:item.p, q:item.q});
  }

  function gripLocal(message) {
    const v = message.contact;
    return Array.isArray(v) && v.length === 3 && finite(v) &&
      Math.hypot(...v) <= locationBound && Math.abs(v[1]) <= 1.35 ? v.slice() : null;
  }
  function gripReachable(room, item, player, local, reach = gripKeepReach, pose = item) {
    if (!player.grip2 || !player.pose || ownCover?.(room.game, player.id) ||
        room.game.caught?.has(player.id) || room.game.fallen?.has(player.id)) return false;
    anchor.fromArray(local).applyQuaternion(rotation.fromArray(pose.q)).add(sweepFrom.fromArray(pose.p));
    eye.fromArray(player.pose).y += 1.18;
    if (Math.abs(eye.y - anchor.y) > 1.55 || eye.distanceToSquared(anchor) > reach ** 2) return false;
    // The ray terminates on the held prop itself. The old map baked its
    // original faces into room geometry: a back ray from an exact mesh hit
    // can hit that same surface at distance zero, or the old copy can cover
    // a moved contact. Ignore only exact triangles owned by this prop, not
    // whole meshes/materials, other furniture, walls or live doors.
    return !visible || visible(room.game, eye, anchor, item.id);
  }
  function findGrip(game, id) {
    for (const item of game.items?.values() ?? []) if (item.grips?.has(id)) return item;
    return null;
  }
  function prune(room, item, time) {
    if (!item.grips) return false;
    if (room.game.phase && !gripPhase(room.game.phase)) {
      settle(item, time);
      return true;
    }
    let changed = false;
    for (const [id, grip] of item.grips) {
      const peer = room.players?.get(id);
      if (peer?.socket && gripReachable(room, item, peer, grip.local)) continue;
      item.grips.delete(id);
      changed = true;
    }
    if (!item.grips.has(item.owner)) {
      const next = item.grips.keys().next().value;
      if (next) {
        item.owner = next;
        item.since = time;
        const grip = item.grips.get(next);
        grip.dx = grip.dz = 0;
      } else settle(item, time);
      changed = true;
    }
    if (changed) room.lobbyDirty = true;
    return changed;
  }
  function detachGrip(room, item, id, time) {
    item.grips.delete(id);
    if (room.players) prune(room, item, time);
    else if (item.owner === id) settle(item, time);
    return true;
  }

  // Server-accepted body motion only. Never take a force, timestamp, or
  // displacement from the item packet, and do not enlarge the pose budget.
  function motion(room, player, next, time) {
    const item = findGrip(room.game, player.id);
    const grip = item?.grips.get(player.id);
    if (!grip || !player.pose) return;
    const dx = next[0] - player.pose[0], dz = next[2] - player.pose[2];
    const distance = Math.hypot(dx, dz);
    if (Math.abs(next[1] - player.pose[1]) > .20 || distance < .001) return;
    const elapsed = Math.min(.16, Math.max(.03, (time - player.poseAt) / 1000));
    const ratio = Math.min(1, gripSpeed * elapsed / distance);
    if (time - grip.stamp > stepExpiry) grip.dx = grip.dz = 0;
    grip.dx += dx * ratio;
    grip.dz += dz * ratio;
    const length = Math.hypot(grip.dx, grip.dz);
    if (length > .30) { grip.dx *= .30 / length; grip.dz *= .30 / length; }
    grip.stamp = time;
    // Only one active grip crew per player; movement needs no new WS messages.
  }

  function blocked(room, player, item, time, reason = 'blocked') {
    if (item.grips) detachGrip(room, item, player.id, time);
    else settle(item, time);
    report(room, item);
    reject(room, player, item.id, reason);
    return false;
  }

  function settle(item, time, position = item.p) {
    Object.assign(item, idle, {p: position.slice(), since: time, v: null});
    delete item.grips;
    delete item.coast;
    return item;
  }

  // Releases whatever the player holds, keeping the last accepted pose.
  function release(game, playerId, time, room) {
    let changed = false;
    for (const item of table(game).values()) {
      if (item.coast?.owner === playerId) { delete item.coast; changed = true; }
      if (item.grips?.has(playerId)) {
        detachGrip(room ?? {game}, item, playerId, time);
        if (room) { room.lobbyDirty = true; report(room, item); }
      } else {
        if (item.owner !== playerId) continue;
        settle(item, time);
      }
      changed = true;
    }
    return changed;
  }

  // A new round starts from the untouched map: every moved prop and throw is dropped.
  function reset(game) {
    game.items = fresh();
    game.itemReset = (game.itemReset ?? 0) + 1;
  }

  function seedTrialItem(game, id, p, time) {
    table(game).set(id, {id, ...idle, p: p.slice(), q: [0, 0, 0, 1], since: time, trial: true, heavy: false});
  }

  function trialStep(room, player, item, destination, time) {
    if (!near(player, destination, 2.65)) return false;
    const previous = sweepFrom.fromArray(item.p);
    const next = sweepTo.fromArray(destination);
    const dt = Math.max(.05, Math.min(.32, (time - item.since) / 1000));
    const pickup = item.trialPickup === true;
    if (Math.hypot(previous.x - next.x, previous.z - next.z) > (pickup ? 1.25 : .24 + dt * 7.2) ||
        Math.abs(previous.y - next.y) > (pickup ? 1.7 : .55 + dt * 4)) return false;
    return !visible || (visible(room.game, previous, next) && visible(room.game, chest(player, eye), next));
  }

  function command(room, player, message, time, allowed) {
    if (message.type !== 'item') return null;
    if (!allowed || !player.pose) return false;
    const items = table(room.game);
    const id = message.id;
    if (typeof id !== 'string' || !id || id.length > 120) return false;
    const action = message.action;
    const item = items.get(id);
    const pose = safePose(message.pose);
    // A helper leaves its own grip; it cannot submit a different transform.
    if (action === 'drop' && item?.grips?.has(player.id) && item.owner !== player.id) {
      detachGrip(room, item, player.id, time);
      report(room, item);
      return true;
    }
    if (!pose) return false;

    if (action === 'settle') {
      // The last orderly driver can stream a short Rapier coast, but has
      // neither ownership nor grip. A fresh grab revokes the tail immediately.
      const lease = item?.coast;
      if (!player.grip2 || !lease || lease.owner !== player.id || item.owner || item.state !== 'idle') return false;
      if (time >= lease.until) { delete item.coast; return false; }
      const dx = pose.p[0] - item.p[0], dz = pose.p[2] - item.p[2];
      const distance = Math.hypot(dx, dz);
      const d = Math.abs(pose.q.reduce((dot, v, i) => dot + v * lease.q[i], 0));
      if (lease.travel + distance > coastTravel || Math.abs(pose.p[1] - lease.y) > coastHeight ||
          2 * Math.acos(Math.min(1,d)) > .85 || !heavyPath(room, player, item, pose.p)) {
        delete item.coast;
        return false;
      }
      lease.travel += distance;
      item.p = pose.p;
      item.q = pose.q;
      report(room, item);
      return true;
    }

    if (action === 'grab') {
      if (room.game.school?.occupants.has('under:' + id)) {
        reject(room, player, id, 'busy');
        return false;
      }
      if ([...items.values()].some(other => other.id !== id && (other.owner === player.id || other.grips?.has(player.id)))) {
        reject(room, player, id, 'owner');
        return false;
      }
      const cooperative = player.grip2 && message.contact !== undefined && message.heavy === true;
      const local = cooperative && gripLocal(message);
      if (cooperative && !local) { reject(room, player, id, 'reach'); return false; }
      if (item?.owner && item.owner !== player.id) {
        if (!local || !item.grips || item.grips.size >= maxGripCrew || !gripReachable(room, item, player, local, 1.95)) {
          reject(room, player, id, 'busy');
          return false;
        }
        if (!item.grips.has(player.id)) item.grips.set(player.id, {local, dx:0, dz:0, stamp:0});
        return true;
      }
      if (!item && items.size >= itemLimit) {
        reject(room, player, id, 'limit');
        return false;
      }
      if (item?.trial && (item.state === 'flying' || message.heavy === true ||
          !near(player, item.p, 2.2) || (visible && !visible(room.game, chest(player, eye), sweepTo.fromArray(item.p))))) {
        reject(room, player, id, 'reach');
        return false;
      }
      if (!near(player, item?.p ?? pose.p, grabReach)) {
        reject(room, player, id, 'reach');
        return false;
      }
      const next = item ?? {id};
      const heavy = next.heavy ?? (next.state === 'push' || message.heavy === true);
      if (next.owner === player.id) return true; // repeated grabs cannot change the active grip
      if (local && (!heavy || !gripReachable(room, next, player, local, 1.95, item ?? pose))) {
        reject(room, player, id, 'reach');
        return false;
      }
      if (local) next.grips = new Map([[player.id, {local, dx:0, dz:0, stamp:0}]]);
      for (const other of items.values()) {
        if (other === next || other.coast?.owner === player.id) delete other.coast;
      }
      Object.assign(next, {id, heavy, owner: player.id, state: heavy ? 'push' : 'held', p: item?.p ?? pose.p, q: item?.q ?? pose.q,
        since: time, stepAt: time});
      if (next.trial) next.trialPickup = true;
      items.set(id, next);
      notify(room, {action: 'item', id, owner: player.id, state: next.state, p: next.p, q: next.q});
      return true;
    }
    if (!item || item.owner !== player.id) {
      reject(room, player, id, 'owner');
      return false;
    }
    if (item.trial && ['hold', 'drop', 'throw'].includes(action) && !trialStep(room, player, item, pose.p, time)) {
      return blocked(room, player, item, time, 'reach');
    }
    if (item.trial) item.trialPickup = false;
    if (action === 'hold') {
      if (item.grips) {
        // The driver sends one bounded pose stream. Local Rapier still owns
        // full convex contacts; this cap and sweep are authority guardrails.
        const dt = Math.min(.3, Math.max(.05, (time - item.since) / 1000));
        const translation = Math.hypot(pose.p[0]-item.p[0], pose.p[2]-item.p[2]);
        const angle = 2*Math.acos(Math.min(1, Math.abs(pose.q.reduce((dot,v,i)=>dot+v*item.q[i],0))));
        if (translation > .15 + 3.5*dt || Math.abs(pose.p[1]-item.p[1]) > .18 || angle > .22+5*dt)
          return blocked(room, player, item, time);
        const grip = item.grips.get(player.id);
        // A driver that has lost contact must not move the crew's last accepted
        // pose before the next pruning tick, or discard every reachable helper.
        if (!grip || !gripReachable(room, item, player, grip.local, gripKeepReach, pose) || !near(player, pose.p, carryReach))
          return blocked(room, player, item, time, 'reach');
      } else if (!near(player, pose.p, carryReach)) {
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
      if (item.grips) {
        // Hand off the last accepted transform, not the old driver's
        // unverified release packet, so the new simulation never teleports.
        detachGrip(room, item, player.id, time);
        if (!item.owner && message.coast === true) item.coast = {
          owner: player.id, until: time + coastDuration, travel: 0, y: item.p[1], q: item.q.slice(),
        };
        report(room, item);
        return true;
      }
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
      if (item.grips && prune(room, item, time)) report(room, item);
      if (item.coast && (time >= item.coast.until || !room.players?.get(item.coast.owner)?.socket ||
          (room.game.phase && !['wait','prep','round'].includes(room.game.phase)))) delete item.coast;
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
        if (landed && onImpact) onImpact(room, position, Math.hypot(...v), time);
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

  // Participant identity and contact are sent only for visible accepted
  // avatars; displacement is sent to the driver alone. Never leak a hiding
  // player's pose or movement through a second snapshot field.
  function withGrips(game, self, players, records, time) {
    if (!self.grip2 || !records) return records;
    const reveal = new Set(players.filter(peer => peer.pose).map(peer => peer.id));
    return records.map(record => {
      const grips = game.items?.get(record.id)?.grips;
      if (!grips?.size) return record;
      const crew = [];
      for (const [id, grip] of grips) {
        if (!reveal.has(id) && id !== self.id) continue;
        crew.push({id, local:grip.local, ...(record.owner === self.id && id !== self.id && time-grip.stamp <= stepExpiry
          ? {step:[grip.dx,grip.dz],stamp:grip.stamp} : {})});
      }
      return crew.length ? {...record, grips:crew} : record;
    });
  }

  function clearSteps(game) {
    for (const item of game.items?.values() ?? []) for (const grip of item.grips?.values() ?? []) {
      grip.dx = grip.dz = 0;
    }
  }

  return {reset, seedTrialItem, release, command, tick, snapshot, motion, withGrips, clearSteps};
}
