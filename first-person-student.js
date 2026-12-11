import {BufferAttribute, Vector3} from 'three';

// The shipped NIS student rigs use one skin primitive for hands, face and
// neck, plus a separate hair primitive. v1 and v2 share the topology but not
// the packed joint indices. Verify the authored bind-space regions, not the
// animation or the bone names, before removing local triangles.
export function maskFirstPersonHead(root) {
  let skin, hair;
  let recognized = true;
  root.updateMatrixWorld(true);
  root.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return;
    if (mesh.material.name === 'skin') {
      if (skin) recognized = false;
      skin = mesh;
    } else if (mesh.material.name === 'hair') {
      if (hair) recognized = false;
      hair = mesh;
    }
  });
  const source = skin?.geometry;
  if (!recognized || source?.groups.length !== 0 || source.index?.count !== 1428 ||
      source.attributes.position?.count !== 248 || hair?.geometry.index?.count !== 1164 ||
      hair.geometry.attributes.position?.count !== 202) return null;

  const point = new Vector3();
  const skinPositions = source.attributes.position;
  const upper = new Uint8Array(skinPositions.count);
  let handVertices = 0;
  for (let i = 0; i < upper.length; i++) {
    const {y} = point.fromBufferAttribute(skinPositions, i).applyMatrix4(skin.matrixWorld);
    if (y >= 1.47 && y <= 1.79) upper[i] = 1;
    else if (y >= .69 && y <= .86) handVertices++;
    else return null;
  }
  if (handVertices !== 84) return null;
  const hairPositions = hair.geometry.attributes.position;
  for (let i = 0; i < hairPositions.count; i++) {
    const {y} = point.fromBufferAttribute(hairPositions, i).applyMatrix4(hair.matrixWorld);
    if (!(y >= 1.47 && y <= 1.79)) return null;
  }

  const index = source.index;
  const kept = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    if (upper[a] !== upper[b] || upper[b] !== upper[c]) return null;
    if (!upper[a]) kept.push(a, b, c);
  }
  if (kept.length === 0 || kept.length === index.count) return null;

  // Only the 248-vertex skin primitive is copied; neither the shared geometry
  // nor the full model seen by another player is changed.
  const geometry = source.clone();
  geometry.setIndex(new BufferAttribute(index.array.constructor.from(kept), 1));
  skin.geometry = geometry;
  hair.visible = false;
  return () => geometry.dispose();
}

export const standingBodyRear = .31;
export function firstPersonBodyRear(crouchWeight, recovering = false) {
  // Leave space between the lens and the jacket even when the camera lowers
  // faster than the crouching articulation. Shoes remain below the viewpoint.
  return standingBodyRear + .18 * crouchWeight + (recovering ? .12 : 0);
}

// The get-up camera glides from the fallen head to the standing position.
// Its horizontal offset is visual, not a movement of the collision capsule.
export function withFirstPersonRecoveryAnchor(root, offset, render) {
  if (!root.visible || (offset.x === 0 && offset.z === 0)) return render();
  const {x, z} = root.position;
  root.position.x += offset.x;
  root.position.z += offset.z;
  try {
    return render();
  } finally {
    root.position.x = x;
    root.position.z = z;
    root.updateMatrixWorld(true);
  }
}
