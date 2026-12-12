import {scanSchoolProps} from './school-props.js';

// Map the exact per-instance or unanimously-owned source-face vertices to a
// stable id. Unknown/ambiguous ownership means solid collision; never omit an
// entire mesh because it uses a furniture material.
export function createPropHitOwners(sourceMeshes) {
  return indexPropHitOwners(scanSchoolProps(sourceMeshes).entries);
}

export function indexPropHitOwners(entries) {
  const duplicateIds = new Set(), ids = new Set();
  for (const {id} of entries) {
    if (ids.has(id)) duplicateIds.add(id);
    ids.add(id);
  }
  const claims = new Map();
  function claim(mesh, index, id) {
    let found = claims.get(mesh);
    if (!found) claims.set(mesh, found = new Map());
    if (!found.has(index)) found.set(index, id);
    else if (found.get(index) !== id) found.set(index, null);
  }
  for (const {id, parts} of entries) {
    for (const {mesh, instance, vertices} of parts) {
      if (instance >= 0) claim(mesh, instance, duplicateIds.has(id) ? null : id);
      else for (const vertex of vertices) claim(mesh, vertex, duplicateIds.has(id) ? null : id);
    }
  }
  return (mesh, a, b, c, instance = -1) => {
    const found = claims.get(mesh);
    if (!found) return null;
    if (instance >= 0) return found.get(instance) ?? null;
    const owner = found.get(a);
    return owner && owner === found.get(b) && owner === found.get(c) ? owner : null;
  };
}
