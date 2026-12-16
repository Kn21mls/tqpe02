// The baked graph supplies walkable school edges; a small, live probe then
// accounts for the scene changing (e.g. a door or furniture crossing the edge).
const detourReach = 7;
const detourEdges = 56;
const localEdges = 32;

function* shortestLivePaths(start, canPass, eligible, accept, limit, {neighbours = node => node.links ?? [], priority} = {}) {
  const parent = new Map([[start, null]]);
  const queue = [start];
  let attempts = 0;
  for (let cursor = 0; cursor < queue.length; cursor++) {
    if (priority) {
      // Tiny bounded queue. Prefer progress toward the known rejoin over
      // exhausting the probe budget scanning the wrong end of the corridor.
      let best = cursor;
      for (let i = cursor + 1; i < queue.length; i++) {
        if (priority(queue[i]) < priority(queue[best])) best = i;
      }
      [queue[cursor], queue[best]] = [queue[best], queue[cursor]];
    }
    const node = queue[cursor];
    if (node !== start && accept(node)) {
      const path = [];
      for (let step = node; step !== start; step = parent.get(step)) path.push(step);
      return path.reverse();
    }
    for (const next of neighbours(node)) {
      if (parent.has(next) || !eligible(next) || attempts >= limit) continue;
      attempts++;
      const clear = canPass(node, next);
      yield;
      if (!clear) continue;
      parent.set(next, node);
      queue.push(next);
    }
  }
  return [];
}

// Find a short bypass back to one known baked route node, not a new clue.
// Focus on the part of the graph between the obstruction and this rejoin.
function* probeHuntBypass(start, rejoin, canPass) {
  if (!rejoin || start.position.distanceToSquared(rejoin.position) > detourReach ** 2) return [];
  const eligible = node => node.position.distanceToSquared(rejoin.position) <= detourReach ** 2;
  return yield* shortestLivePaths(start, canPass, eligible, node => node === rejoin, detourEdges, {
    priority: node => node.position.distanceToSquared(rejoin.position),
  });
}

function finish(probe) {
  let step;
  do { step = probe.next(); } while (!step.done);
  return step.value;
}

export function bypassHuntObstruction(start, rejoin, canPass) {
  return finish(probeHuntBypass(start, rejoin, canPass));
}

// Search from remembered spatial context only. We can cross already inspected
// nodes on the way to a fresh look, but won't walk back just to inspect one.
export function freshHuntBranch(start, anchor, radius, inspected, canPass, random) {
  const radiusSq = radius ** 2;
  const eligible = node => node.position.distanceToSquared(anchor.position) <= radiusSq;
  // Vary tie order for equally near branches without weighting hidden poses.
  const flip = random() > .5;
  return finish(shortestLivePaths(start, canPass, eligible, node => !inspected.has(node), localEdges, {
    neighbours: node => flip && node.links ? [...node.links].reverse() : node.links ?? [],
  }));
}

// Traverse a cached baked route until its destination changes. If a live edge
// closes, spend only two candidate checks per update on a short local bypass.
// Never steer to or read an actor: the caller supplies the remembered node.
export function createHuntPath(route, canPass, onNavigation) {
  let path = [], aim = null, blocked = null, probe = null;
  let planDelay = 0, retryDelay = 0, attempts = 0;
  const reset = () => {
    path = [];
    aim = blocked = probe = null;
    retryDelay = attempts = 0;
  };
  return {
    reset,
    tick(dt) {
      planDelay = Math.max(0, planDelay - dt);
      retryDelay = Math.max(0, retryDelay - dt);
    },
    peek() { return path[0]; },
    next(from, goal) {
      if (from === goal) { reset(); return null; }
      if (goal !== aim && !probe && (!path.length || planDelay <= 0)) { reset(); aim = goal; }
      if (retryDelay > 0) return null;
      if (probe) {
        for (let i = 0; i < 2; i++) {
          const step = probe.next();
          if (!step.done) continue;
          probe = null;
          if (step.value.length) {
            const index = path.indexOf(step.value.at(-1));
            path = [...step.value, ...path.slice(index + 1)];
            onNavigation?.({reason: 'bypass', attempts});
          } else {
            onNavigation?.({reason: 'sealed', attempts});
            retryDelay = .4;
            return null;
          }
          break;
        }
        if (probe) return null;
      }
      if (!path.length) {
        if (planDelay > 0) return null;
        planDelay = .25;
        path = route(from, goal).slice();
        if (!path.length) onNavigation?.({reason: 'no-route'});
      }
      return path.shift() ?? null;
    },
    block(from, edge, allowDetour) {
      path.unshift(edge);
      if (blocked !== edge) { blocked = edge; attempts = 0; }
      if (!allowDetour || attempts >= 2) { retryDelay = .4; return; }
      attempts++;
      onNavigation?.({reason: 'blocked-edge', attempts});
      const rejoin = path[Math.min(4, path.length - 1)];
      probe = probeHuntBypass(from, rejoin, (a, b) =>
        (a !== from || b !== edge) && canPass(a, b));
    },
  };
}
