// Move only one independently validated, already-authored non-cover prop.
// Its source vertices, textures, triangles, mass and grouping all come from the
// same scanner the Three.js school uses, not a replacement model or new map.
import assert from 'node:assert/strict';
import {Vector3} from 'three';

const SOFA='leather_red#1lgoxff'; // pinned current Solo school, not the legacy map

export function selectSofa(source) {
  const sofa=source.props.find(item=>item.id===SOFA);
  assert.ok(sofa && sofa.family==='sofa' && sofa.mass===40 && sofa.parts.length===10,'Solo furniture pilot drift');
  assert.ok(!source.covers.some(cover=>cover.prop===SOFA),'Moving this prop would leave an unbound cover');
  const owners = new Map();
  for (const part of sofa.parts) {
    const mesh=part.mesh;
    assert.ok(part.instance===-1 && source.meshes.includes(mesh) && !source.doors.has(mesh) &&
      !mesh.userData.visualOnly && !mesh.userData.collisionOnly, 'Do not split a hinge, instance or special render leaf');
    let vertices=owners.get(mesh);
    if (!vertices) { vertices=new Map(); owners.set(mesh,vertices); }
    for (const vertex of part.vertices) {
      assert.ok(!vertices.has(vertex),'The same vertex cannot belong to two sofa components');
      vertices.set(vertex,sofa);
    }
  }
  return {sofa,owners};
}

// Bound the physics hull complexity without growing beyond the authored part.
// Keep extreme points from each octant including each single axis, not one
// box across the seat and open leg space.
const directions = [];
for (let x=-2;x<=2;x++) for (let y=-2;y<=2;y++) for (let z=-2;z<=2;z++) {
  if (!(x||y||z)) continue;
  directions.push(new Vector3(x,y,z));
}
export function sofaHulls(sofa) {
  return sofa.parts.map(part => {
    const points=part.local.map(p=>p.clone().applyMatrix4(part.matrix).sub(sofa.home));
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
