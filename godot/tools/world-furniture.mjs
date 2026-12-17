// Select only authored, audited loose furniture from the current Solo school.
// Every moved triangle retains the scanner's original material, vertices,
// normals, UVs and component grouping. Unreviewed props remain static.
import assert from 'node:assert/strict';
import {Vector3} from 'three';

// These are not a broad material whitelist: unchecked chairs and desks stay
// anchored to preserve desks, hides, and authored interaction clearance.
export const furnitureSpecs = Object.freeze([
  {id:'leather_red#1lgoxff', family:'sofa', mass:40, parts:10, triangles:3610, solid:1483},
  {id:'wood_desk#uqipvu', family:'desk', mass:24, parts:4, triangles:48, solid:48},
  {id:'wood_desk#16dh5yk', family:'desk', mass:24, parts:4, triangles:48, solid:48},
]);

export function selectFurniture(source, map) {
  const owners = new Map(), selected = [];
  const anchors = [...map.spawns, map.operatorsReview.entry,
    ...map.operatorsReview.seats, map.operatorsReview.screen];
  for (const spec of furnitureSpecs) {
    const {id, family, mass, parts} = spec;
    const prop=source.props.find(item=>item.id===id);
    assert.ok(prop && prop.family===family && prop.mass===mass && prop.parts.length===parts,
      'Pinned Solo furniture drift: '+id);
    assert.ok(!source.covers.some(c=>c.prop===id || [c.entry,c.threshold,c.inside].some(
      point=>prop.box.distanceToPoint(new Vector3(...point))<1.55)),
      'Moving this prop would leave or encroach on a cover: '+id);
    assert.ok(anchors.every(entry=>prop.box.distanceToPoint(new Vector3(...entry.position))>=1.55),
      'Moving furniture too close to a spawn/activity anchor: '+id);
    for (const hinge of new Set(source.doors.values())) {
      const bounds=hinge.userData.leafBounds;
      const pivot=new Vector3().setFromMatrixPosition(hinge.matrixWorld);
      const rad=Math.max(Math.abs(bounds.min.x),Math.abs(bounds.max.x));
      assert.ok(prop.box.distanceToPoint(pivot)>rad+0.65,
        'Movable furniture occupies a door sweep at rest: '+id);
    }
    if (family!=='sofa') assert.ok(source.props.every(other=>
      prop===other || !prop.box.clone().expandByScalar(.02).intersectsBox(other.box)),
      'Do not mobilize new furniture carrying/overlapping another authored prop: '+id);
    for (const part of prop.parts) {
      const mesh=part.mesh;
      assert.ok(part.instance===-1 && source.meshes.includes(mesh) && !source.doors.has(mesh) &&
        !mesh.userData.visualOnly && !mesh.userData.collisionOnly, 'Do not split a hinge, instance or special render leaf');
      let vertices=owners.get(mesh);
      if (!vertices) { vertices=new Map(); owners.set(mesh,vertices); }
      for (const vertex of part.vertices) {
        assert.ok(!vertices.has(vertex),'A source vertex cannot belong to two movable components: '+id);
        vertices.set(vertex,prop);
      }
    }
    selected.push({prop,spec});
  }
  return {selected,owners};
}

// Bound the physics hull complexity without growing beyond the authored part.
// Keep extreme points from each octant including each single axis, not one
// box across the seat and open leg space.
const directions = [];
for (let x=-2;x<=2;x++) for (let y=-2;y<=2;y++) for (let z=-2;z<=2;z++) {
  if (!(x||y||z)) continue;
  directions.push(new Vector3(x,y,z));
}
export function furnitureHulls(prop) {
  return prop.parts.map(part => {
    // For sparse authored furniture use every unique source point.
    // Dense upholstery gets a bounded support sample in the same source hull.
    const points=part.local.map(p=>p.clone().applyMatrix4(part.matrix).sub(prop.home));
    const unique = [...new Map(points.map(p=>[p.toArray().join(','),p])).values()];
    if (prop.family!=='sofa' && unique.length>=4 && unique.length<=124) return unique.flatMap(p=>p.toArray());
    const selected=new Set();
    for (const direction of directions) {
      let which=-1, highest=-Infinity;
      for (let i=0;i<points.length;i++) {
        const distance=direction.dot(points[i]);
        if (distance>highest) { highest=distance; which=i; }
      }
      assert.ok(which>=0 && Number.isFinite(highest),'Invalid prop hull point');
      selected.add(which);
    }
    assert.ok(selected.size>=4 && selected.size<=124,'Unsafe convex prop hull');
    return [...selected].flatMap(i=>points[i].toArray());
  });
}
