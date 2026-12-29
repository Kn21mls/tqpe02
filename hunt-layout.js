import {Matrix3, Matrix4, Vector3} from 'three';
import {arenaTile} from './hunt-arena.js';
import {panelCount} from './hunt-rules.js';

const down = new Vector3(0, -1, 0);
const headings = [[1,1],[1,-1],[-1,1],[-1,-1],[1,0],[0,1],[-1,0],[0,-1]]
  .map(([x,z]) => new Vector3(x, 0, z).normalize());
const wallMaterial = /wall|column|plaster|concrete|brick|gypsum|granite/i;
const eyeHeight = 1.62, maxStep = .24;
const eyeAt = node => node.position.clone().add(new Vector3(0, eyeHeight, 0));

// The accepted arena is the source of approaches, not visual spawns or streamed room meshes.
// Use the actual wall normal: many walls are diagonal, so axis-aligned boxes can cut through them.
function mount(approach, direction, hit) {
  const centre = approach.position.clone();
  centre.y += 1.30;
  const face = hit(centre, direction, 1.8);
  if (!face?.face || face.distance < .85 || !wallMaterial.test(face.object.material?.name)) return;
  const {object} = face;
  let transform = object.matrixWorld;
  if (object.isInstancedMesh) {
    const instance = new Matrix4();
    object.getMatrixAt(face.instanceId, instance);
    transform = instance.premultiply(transform);
  }
  const normal = face.face.normal.clone().applyNormalMatrix(new Matrix3().getNormalMatrix(transform));
  if (normal.dot(direction) > 0) normal.negate();
  if (Math.abs(normal.y) > .03 || normal.dot(direction) > -.86) return;
  normal.setY(0).normalize();

  const tangent = new Vector3(normal.z, 0, -normal.x);
  const back = normal.clone().negate();
  for (const side of [-.25, .25]) for (const height of [-.25, .25]) {
    const from = face.point.clone().addScaledVector(normal, .38).addScaledVector(tangent, side);
    from.y += height;
    const edge = hit(from, back, .40);
    if (edge?.object !== object || edge.instanceId !== face.instanceId || Math.abs(edge.distance - .38) > .012) return;
  }
  // 8 cm half-depth + 2 cm clear of the face. Check both directions, like the interaction ray.
  const position = face.point.clone().addScaledVector(normal, .10);
  for (const height of [1.25, 1.55, eyeHeight]) {
    centre.y = approach.position.y + height;
    const ray = position.clone().sub(centre);
    const reach = ray.length() - .09;
    if (hit(centre, ray.normalize(), reach) || hit(position, ray.negate(), reach)) return;
  }
  return {position, yaw: Math.atan2(normal.x, normal.z), mounted: true};
}

function clearFootprint(node, hit, sweep) {
  if (!sweep.isClear(eyeAt(node), eyeHeight)) return false;
  return [down, ...headings].every(offset => {
    const probe = node.position.clone().addScaledVector(offset, offset === down ? 0 : .27);
    probe.y += .18;
    const floor = hit(probe, down, .27);
    return floor && Math.abs(floor.point.y - node.position.y) < .06;
  });
}

// A player walks straight up to a panel. Behind a sofa it is in plain sight but
// out of reach, and the arrow leads away from it, round to the narrow gap.
function openFront({position, yaw}, approach, hit, sweep) {
  const facing = new Vector3(Math.sin(yaw), 0, Math.cos(yaw)), along = new Vector3(facing.z, 0, -facing.x);
  const level = approach.position.y, at = new Vector3();
  return [0, -.5, .5].some(side => [.9, 1.2, 1.5].every(far => {
    at.copy(position).addScaledVector(facing, far).addScaledVector(along, side).y = level + eyeHeight;
    const floor = hit(at, down, eyeHeight + .3);
    return floor && Math.abs(floor.point.y - level) < .06 && sweep.isClear(at, eyeHeight);
  }));
}

// Certification runs once per arena, not every frame. Grow a shared tree only along proposed
// paths; a full capsule sweep over every graph edge would stall low-end devices on entry.
// Conservatively drop an approach if we cannot certify a path within the retry budget.
function certify(first, sites, sweep) {
  const checked = new Map([[first, null]]), blocked = new Set();
  for (let attempt = 0; attempt < 12; attempt++) {
    const prev = new Map([[first, null]]);
    for (const from of prev.keys()) for (const to of from.links) {
      if (!prev.has(to) && !blocked.has(to) && Math.abs(to.position.y - from.position.y) <= maxStep) prev.set(to, from);
    }
    const before = blocked.size;
    for (const {approach} of sites) {
      if (!prev.has(approach)) continue;
      const trail = [];
      for (let n = approach; !checked.has(n); n = prev.get(n)) trail.push(n);
      for (const node of trail.reverse()) {
        if (blocked.has(node)) break;
        const last = prev.get(node);
        const delta = node.position.clone().sub(last.position);
        if (sweep(eyeAt(last), eyeHeight, delta.x, delta.y, delta.z) < 1) {
          blocked.add(node);
          break;
        }
        checked.set(node, last);
      }
    }
    if (blocked.size === before) break;
  }
  return guide(first, sites, checked, blocked);
}

function guide(first, sites, checked, blocked) {
  const approved = sites.filter(site => checked.has(site.approach));
  const rejoin = wayBack(checked, blocked);
  for (const site of approved) {
    const trail = [site.approach];
    for (let last = site.approach; last !== first;) {
      last = checked.get(last);
      trail.push(last);
    }
    site.backtrack = checked;
    site.blocked = blocked;
    site.rejoin = rejoin;
    site.trail = trail;
    site.metres = trail.slice(1).reduce((sum, n, i) => sum + n.position.distanceTo(trail[i].position), 0);
  }
  return approved.sort((a, b) => a.metres - b.metres);
}

// Players wander off the certified paths and still need an arrow. From any
// other walkable tile it leads to the nearest certified one, along the same
// links the Monitor walks. Tiles that failed the sweep and tall stair corners
// are crossed only when there is no other way.
function wayBack(checked, blocked) {
  const back = new Map(), queue = [...checked.keys()], doubtful = [];
  for (const pass of [queue, doubtful]) {
    for (const from of pass) for (const to of from.links) {
      if (checked.has(to) || back.has(to) || !to.links.includes(from)) continue;
      if (pass === queue && (blocked.has(to) || Math.abs(to.position.y - from.position.y) > maxStep)) {
        doubtful.push(from);
        continue;
      }
      back.set(to, from);
      pass.push(to);
    }
  }
  return back;
}

const cellOf = value => (value % 3 + 3) % 3;

export function findSchoolPanelSites(arena, hit, sweep, [gridX, gridZ] = [0, 0]) {
  const sites = [];
  for (const [index, approach] of arena.nodes.entries()) {
    // Stable 1.5 m probe grid. Keep both spawns and dead ends clear; no map-specific coordinates.
    const p = approach.position;
    if (cellOf(approach.x) !== gridX || cellOf(approach.z) !== gridZ || approach.links.length < 2 ||
        p.distanceTo(arena.first.position) < 5 || p.distanceTo(arena.hunterStart.position) < 5) continue;
    for (const [side, heading] of headings.entries()) {
      const socket = mount(approach, heading, hit);
      if (!socket || !clearFootprint(approach, hit, sweep) || !openFront(socket, approach, hit, sweep)) continue;
      sites.push({...socket, id: index + ':' + side, approach});
      break;
    }
  }
  return certify(arena.first, sites, sweep);
}

// The search above takes a third of a second on a good computer, right when the
// round should begin. Its result for the published map is kept in a file, written
// by tools/build-hunt-sites.mjs; any other map is searched as before.
const gridName = grid => grid.join('-');
export function packPanelSites(map, arena, grids, search) {
  const index = new Map(arena.nodes.map((node, i) => [node, i]));
  return {map: map.version, nodes: arena.nodes.length, grids: Object.fromEntries(grids.map(grid => {
    const sites = search(grid), {backtrack, blocked} = sites[0];
    return [gridName(grid), {
      sites: sites.map(({id, position, yaw}) => [id, ...position.toArray(), yaw].map(value => typeof value === 'number' ? +value.toFixed(5) : value)),
      paths: [...backtrack].slice(1).flatMap(([node, last]) => [index.get(node), index.get(last)]),
      blocked: [...blocked].map(node => index.get(node)),
    }];
  }))};
}
export function openPanelSites(data, map, arena, grid) {
  const found = data.map === map.version && data.nodes === arena.nodes.length && data.grids[gridName(grid)];
  if (!found) return null;
  const {nodes, first} = arena, checked = new Map([[first, null]]);
  for (let i = 0; i < found.paths.length; i += 2) checked.set(nodes[found.paths[i]], nodes[found.paths[i + 1]]);
  const sites = found.sites.map(([id, x, y, z, yaw]) =>
    ({position: new Vector3(x, y, z), yaw, mounted: true, id, approach: nodes[parseInt(id)]}));
  return guide(first, sites, checked, new Set(found.blocked.map(i => nodes[i])));
}

// Use a conservative lower bound on path spacing: each link spans at least one tile.
function nearby(approach) {
  const hops = new Map([[approach, 0]]);
  for (const [from, depth] of hops) {
    if ((depth + 1) * arenaTile >= 8) break;
    for (const next of from.links) if (!hops.has(next)) hops.set(next, depth + 1);
  }
  return hops;
}

function withGuidance({trail, backtrack, blocked, rejoin, ...station}) {
  // Return to the certified tree first, follow it back to the common junction,
  // then forward to the chosen station. Its approach faces the panel itself.
  const next = new Map([...(rejoin ?? []), ...backtrack]);
  for (const [i, node] of trail.entries()) next.set(node, trail[i - 1]);
  next.set(station.approach, {position: station.position});
  return {...station, toward: node => next.get(node)};
}

export function pickSchoolPanels(sites, seed = 0, wanted = panelCount(1)) {
  const quota = panelCount(1);
  const pool = sites.slice(0, 32);
  const neighbours = pool.map(site => nearby(site.approach));
  const sets = [];
  // Offer a short opening route, then a genuine choice of approaches instead of one chain.
  function select(chosen, start) {
    if (chosen.length === quota) {
      sets.push(chosen);
      return;
    }
    for (let i = start; i < pool.length; i++) {
      const site = pool[i];
      if (chosen.some(other => neighbours[i].has(other.approach) || other.position.distanceTo(site.position) < 6)) continue;
      select([...chosen, site], i + 1);
    }
  }
  select([], 0);
  if (!sets.length) throw Object.assign(new Error('No connected Hunt station set'), {code:'HUNT_NO_LAYOUT'});
  const close = sets.filter(set => set[0].metres <= 14);
  const viable = close.length ? close : sets;
  const split = viable.filter(([lead, ...rest]) => {
    const start = lead.trail.at(-1).position;
    const line = lead.approach.position.clone().sub(start);
    return rest.some(other => other.approach.position.clone().sub(start).dot(line) < 0);
  });
  const spread = split.length ? split : viable;
  const levels = spread.filter(([lead, ...rest]) =>
    rest.some(other => Math.abs(lead.approach.position.y - other.approach.position.y) >= 2.5));
  const deck = levels.length ? levels : spread;
  // One independent, reproducible 100-seed deck. A rematch advances, without resampling on interaction.
  const chosen = [...deck[Math.floor(((seed * 37) % 100) * deck.length / 100)]];
  // Later nights add stations to the same set: each as far from the others as the school allows.
  while (chosen.length < wanted) {
    let best = null, room = 0;
    for (const [i, site] of pool.entries()) {
      if (chosen.some(other => other === site || neighbours[i].has(other.approach))) continue;
      const space = Math.min(...chosen.map(other => other.position.distanceTo(site.position)));
      if (space >= 6 && space > room) { best = site; room = space; }
    }
    if (!best) break;
    chosen.push(best);
  }
  return chosen.map(withGuidance);
}
