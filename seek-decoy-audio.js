import {Vector3} from 'three';

import {spatialRange, spatialReference} from './audio-spatial.js';

export const seekDecoyHeight = .35;
export const seekDecoyEar = 1.2;
const range = 13, extraCornerRange = 4;
const soundHeight = .8, floorTolerance = .45, joinRange = 1.6;
const searchLimit = 192;
const minimumBearing = .45;

// Direct sound retains its existing range. Obstructed sound can travel a short
// same-floor bend, but never arrives through a sealed room, a different storey,
// or a graph segment that a live closed door now blocks.
export function findSeekDecoyCue(arena, listener, source, visible) {
  const straight = listener.distanceTo(source);
  if (straight > range) return null;
  if (visible(listener, source)) return {position: source.toArray()};
  if (!arena.nearestNode) return null;

  const listenerFloor = listener.clone().setY(listener.y - seekDecoyEar);
  const sourceFloor = source.clone().setY(source.y - seekDecoyHeight);
  if (Math.abs(listenerFloor.y - sourceFloor.y) > floorTolerance) return null;

  const first = arena.nearestNode(listenerFloor), last = arena.nearestNode(sourceFloor);
  if (!first || !last || !first.links?.length ||
      first.position.distanceTo(listenerFloor) > joinRange || last.position.distanceTo(sourceFloor) > joinRange) return null;
  const a = new Vector3(), b = new Vector3();
  const sample = (out, node) => out.copy(node.position).setY(node.position.y + soundHeight);
  const enter = sample(a, first), leave = sample(b, last);
  const endDistance = leave.distanceTo(source);
  const max = Math.min(range, straight + extraCornerRange);
  const enterDistance = enter.distanceTo(listener);
  if (enterDistance + endDistance > max || !visible(listener, enter) || !visible(leave, source)) return null;

  const dist = new Map([[first, enterDistance]]), previous = new Map();
  const queued = [{node:first, distance:enterDistance}];
  let looked = 0;
  while (queued.length && looked++ < searchLimit) {
    let next = 0;
    for (let i = 1; i < queued.length; i++) if (queued[i].distance < queued[next].distance) next = i;
    const {node, distance} = queued.splice(next, 1)[0];
    if (distance !== dist.get(node)) continue;
    if (node === last) {
      const path = [last];
      for (let step = previous.get(last); step; step = previous.get(step)) path.push(step);
      // Pan at the last visible point on the near side of the bend, not at a
      // hidden exact map position through solid geometry. A nearly coincident
      // point has no useful bearing (likely just the listener's own node).
      let bearing = null;
      for (const step of path.reverse()) {
        const point = sample(a, step);
        if (!visible(listener, point)) break;
        if (Math.hypot(listener.x - point.x, listener.z - point.z) >= minimumBearing) bearing = point.clone();
      }
      if (!bearing) return null;
      // The proxy is nearer than the real sound; compensate without exposing
      // source/route coordinates or fine-grained acoustic distance to the client.
      const effective = distance + endDistance;
      const physicalGain = d => spatialRange - Math.max(spatialReference, d);
      const strength = .74 * physicalGain(effective) / physicalGain(listener.distanceTo(bearing));
      return {position: bearing.toArray(), strength: Math.min(1, Math.max(.125, Math.round(strength * 8) / 8))};
    }
    for (const adjacent of node.links ?? []) {
      const position = adjacent.position;
      if (Math.abs(position.y - sourceFloor.y) > floorTolerance) continue;
      const step = node.position.distanceTo(position);
      const walked = distance + step;
      if (walked + endDistance > max || walked >= (dist.get(adjacent) ?? Infinity) ||
          !visible(sample(a, node), sample(b, adjacent))) continue;
      dist.set(adjacent, walked);
      previous.set(adjacent, node);
      queued.push({node:adjacent, distance:walked});
    }
  }
  return null;
}
