// A direct acoustic line can cross the atrium; an occluded cue must fit through
// an actual, currently open route within its sound budget. No hidden live tracking.
export function canHearHuntNoise({arena, listener, source, radius, clearSegment}) {
  const distance = listener.distanceTo(source);
  if (!Number.isFinite(radius) || radius <= 0 || !Number.isFinite(distance) || distance > radius) return false;
  if (clearSegment(listener, source)) return true;

  const from = arena.nearestNode(listener), to = arena.nearestNode(source);
  if (!from || !to || from === to) return false;
  if (!clearSegment(listener, from.position) || !clearSegment(to.position, source)) return false;
  const budget = radius - to.position.distanceTo(source);
  const edgePenalty = .15; // freestanding sound loses energy through bends/portals
  const frontier = [{node: from, spent: listener.distanceTo(from.position)}];
  const best = new Map([[from, frontier[0].spent]]);
  // Small bounded search on authored nav links, shared with movement but using
  // the live acoustic height. A shut door or barricade cannot become an open portal.
  for (let visited = 0; frontier.length && visited < 96; visited++) {
    frontier.sort((a, b) => b.spent - a.spent);
    const {node, spent} = frontier.pop();
    if (spent > best.get(node) || spent > budget) continue;
    if (node === to) return true;
    for (const next of node.links ?? []) {
      const cost = spent + node.position.distanceTo(next.position) + edgePenalty;
      if (cost + next.position.distanceTo(to.position) > budget || cost >= (best.get(next) ?? Infinity)) continue;
      if (!clearSegment(node.position, next.position)) continue;
      best.set(next, cost);
      frontier.push({node: next, spent: cost});
    }
  }
  return false;
}
