import {InstancedMesh, Mesh, Vector3} from 'three';
import {createArenaRaycast} from './hunt-arena.js';
import {createPropHitOwners} from './prop-hit-owner.js';

// The school as a room's rules know it: every door shut and every thing where
// the map put it, whatever has been opened or carried away on the screen since.
// Call it while the doors are shut. `hit` is the search the room service has.
export function createStillCollision(meshes) {
  const sources = new Map();
  for (const mesh of meshes) {
    let still;
    if (mesh.isInstancedMesh) {
      still = new InstancedMesh(mesh.geometry, mesh.material, mesh.count);
      still.instanceMatrix.copy(mesh.instanceMatrix);
    } else still = new Mesh(mesh.geometry, mesh.material);
    still.raycast = mesh.raycast;
    still.layers.mask = mesh.layers.mask;
    still.matrixWorld.copy(mesh.matrixWorld);
    sources.set(still, mesh);
  }
  const cast = createArenaRaycast([...sources.keys()]), owner = createPropHitOwners(meshes);
  const probe = new Vector3();
  return function hit(origin, heading, far, ignorePropId = null) {
    let contact = cast(origin, heading, far);
    if (!ignorePropId) return contact;
    let gone = 0;
    while (contact?.face) {
      const {object, instanceId, face: {a, b, c}} = contact;
      if (owner(sources.get(object), a, b, c, instanceId) !== ignorePropId) break;
      gone += contact.distance + .001;
      contact = gone < far ? cast(probe.copy(origin).addScaledVector(heading, gone), heading, far - gone) : undefined;
    }
    if (contact) contact.distance += gone;
    return contact;
  };
}
