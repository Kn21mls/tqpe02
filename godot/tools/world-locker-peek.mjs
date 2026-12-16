// Build-time fitting only. A peek is a camera behind one real punched hole,
// not a transparent texture, widened vent, or camera outside the locker.
import assert from 'node:assert/strict';
import {BufferAttribute,BufferGeometry,DoubleSide,Ray,Vector3} from 'three';
import {MeshBVH} from 'three-mesh-bvh';

const PEEK_DISTANCE = .055;
const FORWARD_REACH = 8;
const MIN_CORRIDOR_REACH = 1.20;
const UP = new Vector3(0,1,0);

function lockerCentres({points,perimeter}) {
  const adjacency = new Map();
  for (const [a,b] of perimeter.values()) {
    if (!adjacency.has(a)) adjacency.set(a,[]);
    if (!adjacency.has(b)) adjacency.set(b,[]);
    adjacency.get(a).push(b);
    adjacency.get(b).push(a);
  }
  const centres=[], seen=new Set();
  for (const seed of adjacency.keys()) {
    if (seen.has(seed)) continue;
    const ids=[], pending=[seed];
    while (pending.length) {
      const k=pending.pop();
      if (seen.has(k)) continue;
      ids.push(k); seen.add(k);
      pending.push(...adjacency.get(k));
    }
    if (ids.length!==10 || ids.some(id=>adjacency.get(id).length!==2)) continue;
    const rim=ids.map(id=>points[id]);
    const centre = rim.reduce((sum,p)=>sum.add(p),new Vector3()).multiplyScalar(.1);
    if (rim.every(p=>Math.abs(p.distanceTo(centre)-.0045)<.0001)) centres.push(centre);
  }
  // A few triangulations join adjacent arcs or split around the source UV
  // seam. Only intact physical rings are eligible; never guess the rest.
  return centres;
}

function lockerContours(surfaces) {
  const owners=new Map();
  for (const part of surfaces) {
    if (!part.lockerLeaf) continue;
    const vertexIds=[];
    // Merge tile-edge duplicates at the exact float32 positions used by
    // the renderer. Source-only rings altered by the pack's degenerate
    // triangle rejection cannot be chosen as a focal point.
    for (let i=0;i<part.p.length;i+=3) {
      const tag=part.uv2[i/3*2];
      if (!owners.has(tag)) owners.set(tag,{points:[],byPoint:new Map(),perimeter:new Map()});
      const owner=owners.get(tag);
      const p=new Vector3(Math.fround(part.p[i]),Math.fround(part.p[i+1]),Math.fround(part.p[i+2]));
      const key=p.toArray().join('/');
      if (!owner.byPoint.has(key)) {
        owner.byPoint.set(key,owner.points.length);
        owner.points.push(p);
      }
      vertexIds.push([tag,owner.byPoint.get(key)]);
    }
    for (let i=0;i<part.index.length;i+=3) {
      const [tag,a]=vertexIds[part.index[i]];
      const [tagB,b]=vertexIds[part.index[i+1]];
      const [tagC,c]=vertexIds[part.index[i+2]];
      assert.ok(tag===tagB && tag===tagC, 'Triangle crosses locker identities');
      const edges=owners.get(tag).perimeter;
      for (const [from,to] of [[a,b],[b,c],[c,a]]) {
        const key=Math.min(from,to)+'/'+Math.max(from,to);
        if (edges.has(key)) edges.delete(key);
        else edges.set(key,[from,to]);
      }
    }
  }
  return new Map([...owners].map(([tag,topology])=>[tag,lockerCentres(topology)]));
}

export function bindLockerPeeks(covers, zones) {
  // Trace the exact float32 static visual mesh the client sees, excluding the
  // intentionally opaque collision-only leaves. No ray ever authorizes travel.
  const surfaces = [...zones.values()].flatMap(zone=>[...zone.surfaces.values()])
    .filter(part=>!part.collisionOnly);
  const holesByTag = lockerContours(surfaces);
  const points = new Float32Array(surfaces.reduce((size,part)=>size+part.p.length,0));
  const indices = new Uint32Array(surfaces.reduce((size,part)=>size+part.index.length,0));
  let cursor=0, offset=0;
  for (const part of surfaces) {
    points.set(part.p,cursor);
    for (const idx of part.index) indices[offset++]=cursor/3+idx;
    cursor+=part.p.length;
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position',new BufferAttribute(points,3));
  geo.setIndex(new BufferAttribute(indices,1));
  const bvh = new MeshBVH(geo);
  let minimum=FORWARD_REACH;
  for (const cover of covers) {
    if (!cover.lockerMotion) continue;
    const tucked = new Vector3(...cover.inside);
    const threshold = new Vector3(...cover.threshold);
    const outward = new Vector3(...cover.entry).sub(threshold).setY(0).normalize();
    const side = new Vector3(-outward.z,0,outward.x);
    const holes = holesByTag.get(cover.lockerMotion.tag);
    assert.ok(holes?.length,'No measured openings for '+cover.id);
    let best=null;
    for (const hole of holes) {
      if (hole.y<=tucked.y) continue; // use the upper perforations
      const camera = hole.clone().addScaledVector(outward,-PEEK_DISTANCE);
      const reach = bvh.raycastFirst(new Ray(camera,outward),DoubleSide,0,FORWARD_REACH)?.distance ?? FORWARD_REACH;
      if (reach<MIN_CORRIDOR_REACH) continue;
      const delta = camera.clone().sub(tucked);
      const distance = delta.length();
      if (bvh.raycastFirst(new Ray(tucked,delta.normalize()),DoubleSide,0,distance-.001)) continue;
      // Margin rays must also escape the metal; keep the centre ray robust
      // against float32 conversion and a camera that is not pixel-perfect.
      const stable = [[-1,0],[1,0],[0,-1],[0,1]].every(([x,y])=>{
        const point = hole.clone().addScaledVector(side,x*.002).addScaledVector(UP,y*.002);
        const ray = new Ray(camera,point.sub(camera).normalize());
        return !bvh.raycastFirst(ray,DoubleSide,0,.20);
      });
      if (!stable) continue;
      const lateral = Math.abs(hole.clone().sub(threshold).dot(side));
      const score = reach-lateral*.20+(hole.y-tucked.y)*.01;
      if (!best || score>best.score) best={camera,hole,score,reach};
    }
    assert.ok(best,'No clear, contained level locker view: '+cover.id);
    minimum = Math.min(minimum,best.reach);
    cover.lockerPeek={eye:best.camera.toArray(),hole:best.hole.toArray()};
  }
  assert.ok(minimum>=MIN_CORRIDOR_REACH);
  console.log('Level locker views: %d, minimum centre sightline: %s m',holesByTag.size,minimum.toFixed(3));
}
