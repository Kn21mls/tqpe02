import {Vector3} from 'three';

export const seekDecoyHeight = .35;
export const seekDecoyEar = 1.2;
const range = 13, extraCornerRange = 4;
const soundHeight = .8, floorTolerance = .45, joinRange = 1.6;
const searchLimit = 192;

// Direct sound retains its existing range. Obstructed sound can travel a short
// same-floor bend, but never arrives through a sealed room, a different storey,
// or a graph segment that a live closed door now blocks.
export function hearsSeekDecoy(arena, listener, source, visible) {
  const straight = listener.distanceTo(source);
  if (straight > range) return false;
  if (visible(listener, source)) return true;
  if (!arena.nearestNode) return false;

  const listenerFloor = listener.clone().setY(listener.y - seekDecoyEar);
  const sourceFloor = source.clone().setY(source.y - seekDecoyHeight);
  if (Math.abs(listenerFloor.y - sourceFloor.y) > floorTolerance) return false;

  const first = arena.nearestNode(listenerFloor), last = arena.nearestNode(sourceFloor);
  if (!first || !last || !first.links?.length ||
      first.position.distanceTo(listenerFloor) > joinRange || last.position.distanceTo(sourceFloor) > joinRange) return false;
  const a = new Vector3(), b = new Vector3();
  const sample = (out, node) => out.copy(node.position).setY(node.position.y + soundHeight);
  const enter = sample(a, first), leave = sample(b, last);
  const endDistance = leave.distanceTo(source);
  const max = Math.min(range, straight + extraCornerRange);
  const enterDistance = enter.distanceTo(listener);
  if (enterDistance + endDistance > max || !visible(listener, enter) || !visible(leave, source)) return false;

  const dist = new Map([[first, enterDistance]]);
  const queued = [{node:first, distance:enterDistance}];
  let looked = 0;
  while (queued.length && looked++ < searchLimit) {
    let next = 0;
    for (let i = 1; i < queued.length; i++) if (queued[i].distance < queued[next].distance) next = i;
    const {node, distance} = queued.splice(next, 1)[0];
    if (distance !== dist.get(node)) continue;
    if (node === last) return true;
    for (const adjacent of node.links ?? []) {
      const position = adjacent.position;
      if (Math.abs(position.y - sourceFloor.y) > floorTolerance) continue;
      const step = node.position.distanceTo(position);
      const walked = distance + step;
      if (walked + endDistance > max || walked >= (dist.get(adjacent) ?? Infinity) ||
          !visible(sample(a, node), sample(b, adjacent))) continue;
      dist.set(adjacent, walked);
      queued.push({node:adjacent, distance:walked});
    }
  }
  return false;
}
