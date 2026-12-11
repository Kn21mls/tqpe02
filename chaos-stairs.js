import {Vector3} from 'three';

// Match the actual player capsule in school-physics.js.
const width = .26;
const down = new Vector3(0,-1,0), up = new Vector3(0,1,0);
const side = new Vector3(), f = new Vector3(), t = new Vector3(), ray = new Vector3();

export function clearStairEdge(hit, a, b) {
  side.subVectors(b,a).setY(0);
  if (side.lengthSq() < .001) return false;
  side.normalize().cross(up);
  for (const offset of [-width,0,width]) for (const height of [.48,1,1.5]) {
    f.copy(a).addScaledVector(side,offset).y += height;
    t.copy(b).addScaledVector(side,offset).y += height;
    const d = ray.subVectors(t,f).length();
    if (hit(f,ray.divideScalar(d),Math.max(0,d-.03))) return false;
  }
  for (const offset of [-width,width]) {
    t.copy(b).addScaledVector(side,offset).y += .23;
    if (!hit(t,down,.61)) return false;
  }
  return true;
}

// The pinned authored navigation includes connected school stairs. Recheck
// each edge with a walking footprint; the central ray alone can cut a rail.
export function findChaosStairs(arena, hit) {
  if (!arena.route || !arena.first || !arena.hunterStart) return null;
  const primary = [arena.first,...arena.route(arena.first,arena.hunterStart)];
  const descent = primary.map((n,i) => i ? primary[i-1].position.y-n.position.y : 0);
  const start = descent.findIndex(d=>d>.10)-1, end = descent.findLastIndex(d=>d>.10);
  if (start<0 || end-start<10 || end-start>30 ||
      primary[start].position.y-primary[end].position.y<2.6) return null;
  const mid = primary[Math.min(start+5,end)].position;
  // The shared navigation route only promises connectivity. Keep the
  // bidirectional walking clearance requirement here even when the shared
  // router has no edge predicate.
  const parent = new Map([[primary[start],null]]), queue = [primary[start]];
  for (const a of queue) {
    if (a===primary[end]) break;
    for (const b of a.links) {
      if (parent.has(b) || b.position.distanceToSquared(mid)>=8**2 ||
          !clearStairEdge(hit,a.position,b.position) || !clearStairEdge(hit,b.position,a.position)) continue;
      parent.set(b,a);
      queue.push(b);
    }
  }
  const course=[];
  if (parent.has(primary[end])) {
    for (let node=primary[end];node;node=parent.get(node)) course.push(node);
    course.reverse();
  }
  if (course.length<12 || course.length>32 || course.at(-1)!==primary[end]) return null;
  const gates = Array.from({length:5},(_,i)=>course[Math.round(i*(course.length-1)/4)].position.toArray());
  if (gates.some((p,i)=>i&&p[1]>=gates[i-1][1]-.14)) return null;
  return {gates,nodes:course.map(n=>n.position.toArray())};
}

export function advanceStairCourse(gates, step, pose, supportY) {
  const next = gates[step];
  if (!next || Math.abs(pose[1]-supportY)>.32 || Math.abs(supportY-next[1])>.34 ||
      (pose[0]-next[0])**2+(pose[2]-next[2])**2>.88**2) return {step,complete:false};
  return {step: (step+1)%gates.length, complete:step+1===gates.length};
}
