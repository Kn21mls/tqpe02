// The baked graph supplies walkable school edges; a small, live probe then
// accounts for the scene changing (e.g. a door or furniture crossing the edge).
const detourReach = 7;
const detourEdges = 56;
const localEdges = 32;

function shortestLivePaths(start, canPass, eligible, accept, limit, {neighbours = node => node.links ?? [], priority} = {}) {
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
      if (!canPass(node, next)) continue;
      parent.set(next, node);
      queue.push(next);
    }
  }
  return [];
}

// Find a short bypass back to one known baked route node, not a new clue.
// Focus on the part of the graph between the obstruction and this rejoin.
export function bypassHuntObstruction(start, rejoin, canPass) {
  if (!rejoin || start.position.distanceToSquared(rejoin.position) > detourReach ** 2) return [];
  const eligible = node => node.position.distanceToSquared(rejoin.position) <= detourReach ** 2;
  return shortestLivePaths(start, canPass, eligible, node => node === rejoin, detourEdges, {
    priority: node => node.position.distanceToSquared(rejoin.position),
  });
}

// Search from remembered spatial context only. We can cross already inspected
// nodes on the way to a fresh look, but won't walk back just to inspect one.
export function freshHuntBranch(start, anchor, radius, inspected, canPass, random) {
  const radiusSq = radius ** 2;
  const eligible = node => node.position.distanceToSquared(anchor.position) <= radiusSq;
  // Vary tie order for equally near branches without weighting hidden poses.
  const flip = random() > .5;
  return shortestLivePaths(start, canPass, eligible, node => !inspected.has(node), localEdges, {
    neighbours: node => flip && node.links ? [...node.links].reverse() : node.links ?? [],
  });
}
