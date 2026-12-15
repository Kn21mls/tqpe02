import {Box3, Matrix4, Ray, Vector3} from 'three';

const eye = 1.62;
// How far a prop reaches from its centre: the server knows a piece by its stable id, whose prefix
// is the material, and never trusts a size sent by a client.
function propRadius(id) {
  const family = String(id).split('#')[0];
  if (/desk|table/.test(family)) return .75;
  if (/leather|sofa/.test(family)) return .95;
  if (/chair/.test(family)) return .35;
  if (/cabinet|cooler/.test(family)) return .45;
  return .22;
}
const down = new Vector3(0, -1, 0);
const up = new Vector3(0, 1, 0);
// The inverse swing rotates a stationary centre along a quarter circle in
// leaf coordinates. The arc intersects a rectangle iff an endpoint is
// inside or it crosses one of the four edges. No angular sampling gap.
function touchesSwing(x, z, side, {min, max}) {
  const inside = (a, b) => a >= min.x && a <= max.x && b >= min.z && b <= max.z;
  if (inside(x, z) || inside(-side * z, side * x)) return true;
  const radiusSquared = x * x + z * z;
  const epsilon = 1e-10 * Math.max(1, radiusSquared);
  const onArc = (a, b) => x * a + z * b >= -epsilon && side * (x * b - z * a) >= -epsilon;
  const edge = (fixed, low, high, vertical) => {
    const remaining = radiusSquared - fixed * fixed;
    if (remaining < -epsilon) return false;
    const other = Math.sqrt(Math.max(0, remaining));
    const crossing = v => v >= low && v <= high && (vertical ? onArc(fixed, v) : onArc(v, fixed));
    return crossing(other) || crossing(-other);
  };
  return edge(min.x, min.z, max.z, true) || edge(max.x, min.z, max.z, true) ||
    edge(min.z, min.x, max.x, false) || edge(max.z, min.x, max.x, false);
}

export function createSchoolInteractions(layout, hit) {
  const covers = new Map((layout?.covers ?? []).map(({id, entry, threshold, prop}) => [id, {
    prop,
    entry: new Vector3().fromArray(entry).addScaledVector(down, eye),
    threshold: new Vector3().fromArray(threshold),
  }]));
  const doors = new Map((layout?.doors ?? []).map(({key, pair, center, matrix, min, max}) => {
    const closed = new Matrix4().fromArray(matrix);
    const box = new Box3(new Vector3().fromArray(min), new Vector3().fromArray(max)).expandByScalar(.026);
    const poses = new Map([-1, 1].map(side => {
      const open = closed.clone().multiply(new Matrix4().makeRotationY(side * Math.PI / 2));
      return [side, {matrix: open, inverse: open.clone().invert()}];
    }));
    return [key, {pair, center: new Vector3().fromArray(center), box, closed: closed.clone().invert(), poses}];
  }));
  const enabled = Boolean(layout);
  const point = new Vector3(), target = new Vector3();
  const fresh = () => ({occupants: new Map(), hiding: new Map(), doors: new Map(), revision: 0, motions: new Map()});
  const school = game => game.school ??= fresh();
  const ownCover = (game, id) => game.school?.hiding.get(id);

  const ray = new Ray(), probe = new Vector3(), localHit = new Vector3(), sight = new Vector3();
  function blocked(game, origin, heading, length, ignorePropId) {
    const open = game.school?.doors;
    if (!open?.size) return Boolean(hit(origin, heading, length, ignorePropId));
    for (const [key, side] of open) {
      const door = doors.get(key);
      const pose = door?.poses.get(side);
      if (!pose) continue;
      ray.set(origin, heading).applyMatrix4(pose.inverse);
      if (ray.intersectBox(door.box, localHit) && localHit.applyMatrix4(pose.matrix).distanceToSquared(origin) < length ** 2) return true;
    }
    // The immutable map still contains the closed leaf. Ignore only hits inside its original local bounds.
    probe.copy(origin);
    let distance = 0;
    for (let step = 0; step < 12 && distance < length; step++) {
      const contact = hit(probe, heading, length - distance, ignorePropId);
      if (!contact) return false;
      let closedLeaf = false;
      for (const key of open.keys()) {
        const door = doors.get(key);
        if (door?.box.containsPoint(localHit.copy(probe).addScaledVector(heading, contact.distance).applyMatrix4(door.closed))) {
          closedLeaf = true;
          break;
        }
      }
      if (!closedLeaf) return true;
      distance += contact.distance + .038;
      probe.copy(origin).addScaledVector(heading, distance);
    }
    return distance < length;
  }

  // A barricade: a prop standing in the swept arc blocks the swing. Only props at
  // rest or being pushed count; a carried one moves with its player.
  const inLeaf = new Vector3(), expandedLeaf = new Box3();
  function propBlocksDoor(game, key, side) {
    const door = doors.get(key);
    if (!door || !game.items?.size) return false;
    for (const item of game.items.values()) {
      if (item.state !== 'idle' && item.state !== 'push') continue;
      const {x, y, z} = inLeaf.fromArray(item.p).applyMatrix4(door.closed);
      expandedLeaf.copy(door.box).expandByScalar(propRadius(item.id) * .85);
      if (y >= expandedLeaf.min.y && y <= expandedLeaf.max.y && touchesSwing(x, z, side, expandedLeaf)) return true;
    }
    return false;
  }

  function visible(game, from, to) {
    const range = sight.subVectors(to, from).length();
    if (range <= .12) return true;
    sight.divideScalar(range);
    return !blocked(game, from, sight, range - .09) && !blocked(game, to, sight.negate(), range - .09);
  }

  // Body sweeps need the full segment, not visibility's lenient reach and
  // endpoint guard. Probe both directions and a millimetre past each end so
  // consecutive packets cannot step onto a thin door/wall before crossing it.
  function bodyMotionClear(game, from, to) {
    const range = sight.subVectors(to, from).length();
    if (range <= 1e-8) return true;
    sight.divideScalar(range);
    return !blocked(game, from, sight, range + .001) &&
      !blocked(game, to, sight.negate(), range + .001);
  }

  // Short owner pose increments also need wall checks for furniture. The
  // player/interaction visibility helper deliberately skips paths <= .12 m.
  function propMotionClear(game, from, to, ignorePropId) {
    const range = sight.subVectors(to, from).length();
    if (range <= .003) return true;
    sight.divideScalar(range);
    return !blocked(game, from, sight, range - .002, ignorePropId) && !blocked(game, to, sight.negate(), range - .002, ignorePropId);
  }

  function motion(state, id, time) {
    state.motions.set(id, time + 1000);
    if (state.motions.size > 24) state.motions.delete(state.motions.keys().next().value);
  }

  function release(game, player, time) {
    const id = ownCover(game, player.id);
    if (!id) return false;
    const state = school(game);
    state.hiding.delete(player.id);
    if (state.occupants.get(id) === player.id) {
      state.occupants.delete(id);
      if (Number.isFinite(time)) motion(state, id, time);
      else state.motions.delete(id);
    }
    return true;
  }

  function nearEntry(game, player, cover) {
    point.fromArray(player.pose);
    if (Math.abs(point.y - cover.entry.y) > .40 || point.distanceToSquared(cover.entry) > 1.55 ** 2) return false;
    point.y += .92;
    target.copy(cover.entry).y += .92;
    return visible(game, point, target);
  }

  return {
    reset(game) { if (enabled) game.school = fresh(); },
    ownCover,
    inspect(game, player, key, time) {
      const cover = covers.get(key);
      if (!player.pose || !cover || game.items?.has(cover.prop) || !nearEntry(game, player, cover)) return null;
      const [x, , z, yaw] = player.pose;
      const dx = cover.threshold.x - x, dz = cover.threshold.z - z;
      if (-Math.sin(yaw) * dx - Math.cos(yaw) * dz < Math.hypot(dx, dz) * .55) return null;
      const state = school(game);
      motion(state, key, time);
      return {occupant: state.occupants.get(key), until: state.motions.get(key)};
    },
    coverEntry(game, id) { return covers.get(ownCover(game, id))?.entry; },
    release,
    visible,
    propMotionClear,
    bodyMotionClear,
    command(game, player, message, time, allowed) {
      if (!['cover-enter', 'cover-leave', 'door'].includes(message.type)) return null;
      if (!enabled || !player.pose) return false;
      const state = school(game);
      const current = ownCover(game, player.id);
      if (message.type === 'cover-leave') {
        if (!current || message.key !== current) return false;
        const cover = covers.get(current);
        const position = message.feet;
        if (!Array.isArray(position) || position.length !== 3 || !position.every(Number.isFinite)) return false;
        point.fromArray(position);
        target.copy(point).y += .3;
        const floor = hit(target, down, .95);
        const outward = target.subVectors(cover.entry, cover.threshold).setY(0);
        if (!floor || Math.abs(floor.point.y - cover.entry.y) > .25 || point.distanceToSquared(cover.entry) > 1.45 ** 2 ||
            outward.dot(point.clone().sub(cover.threshold).setY(0)) < .04) return false;
        const walkHeight = .76;
        point.y = floor.point.y + walkHeight;
        target.copy(cover.entry).y += walkHeight;
        if (!visible(game, target, point)) return false;
        // A valid floor and a clear centre line alone can still leave the head
        // inside a table, overhang, or the edge of an open door.
        for (const [x, z] of [[0, 0], [-.23, 0], [.23, 0], [0, -.23], [0, .23]]) {
          target.set(point.x + x, floor.point.y + .06, point.z + z);
          if (blocked(game, target, up, eye)) return false;
        }
        player.pose = [point.x, floor.point.y, point.z, player.pose[3]];
        player.poseAt = time;
        return release(game, player, time);
      }
      if (!allowed || current || time < (player.nextSchoolActionAt ?? 0)) return false;
      player.nextSchoolActionAt = time + 120;
      if (message.type === 'cover-enter') {
        const cover = covers.get(message.key);
        const item = game.items?.get(cover?.prop);
        if (item || !cover || state.occupants.has(message.key) || !nearEntry(game, player, cover)) return false;
        state.occupants.set(message.key, player.id);
        state.hiding.set(player.id, message.key);
        motion(state, message.key, time);
        return true;
      }
      const center = doors.get(message.key)?.center;
      point.fromArray(player.pose).y += 1;
      if (!center || point.distanceToSquared(center) > 2.8 ** 2) return false;
      const heading = target.subVectors(center, point);
      const range = heading.length();
      if (range > .35 && hit(point, heading.divideScalar(range), range - .27)) return false;
      const side = message.side === -1 ? -1 : 1;
      const other = doors.get(message.key).pair;
      const pair = other && doors.get(other)?.pair === message.key ? other : null;
      if (!state.doors.has(message.key) && !(pair && state.doors.has(pair))) {
        if (propBlocksDoor(game, message.key, side) || (pair && propBlocksDoor(game,pair,-side))) return false;
        state.doors.set(message.key, side);
        if (pair) state.doors.set(pair, -side);
      } else {
        // A prop can enter the sweep after opening. Both leaves must be
        // clear along their actual arcs, not a side proposed by the closer.
        const opened = state.doors.get(message.key);
        const paired = pair && state.doors.get(pair);
        if ((opened && propBlocksDoor(game, message.key, opened)) ||
            (paired && propBlocksDoor(game, pair, paired))) return false;
        state.doors.delete(message.key);
        if (pair) state.doors.delete(pair);
      }
      state.revision++;
      return true;
    },
    snapshot(game) {
      if (!enabled) return {};
      const state = school(game);
      return {schoolRevision: state.revision, doorsOpen: [...state.doors]};
    },
    forPlayer(game, player, time) {
      if (!enabled) return {};
      const state = school(game);
      const id = ownCover(game, player.id);
      const position = player.pose ?? player.lobbySpawn;
      if (!position) return id ? {myCover: id} : {};
      point.fromArray(position).y += .92;
      const seen = key => {
        const cover = covers.get(key);
        if (!cover || cover.threshold.distanceToSquared(point) >= 5 ** 2) return false;
        target.copy(cover.entry).y += .92;
        return visible(game, point, target);
      };
      const busy = [...state.occupants.keys()].filter(seen);
      const motions = [...state.motions].filter(([key, until]) => until > time && seen(key));
      return {myCover: id ?? null, ...(busy.length ? {busyCovers: busy} : {}), ...(motions.length ? {coverMotions: motions} : {})};
    },
  };
}
