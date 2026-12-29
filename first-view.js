import {Frustum, Group, Matrix4} from 'three';

// What the shader of a mesh depends on besides its material.
const shape = mesh => mesh.material.uuid + (mesh.isInstancedMesh ? 'i' : '') + (mesh.instanceColor ? 'c' : '') +
  Object.keys(mesh.geometry.attributes).sort().join();

// The graphics driver links shaders side by side when it gets them all at once,
// and one after another when each draw of the first frame waits for its own.
// So hand over those of the first view while the collision data is being built.
// Nothing is drawn, replaced or waited for here.
export function linkFirstView(model, camera, spawn, compile) {
  const view = camera.clone(), [x, y, z] = spawn.direction;
  view.position.fromArray(spawn.position);
  view.rotation.set(Math.asin(y), Math.atan2(-x, -z), 0, 'YXZ');
  view.updateMatrixWorld(true);
  const frustum = new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse));
  const seen = new Set(), batch = new Group();
  model.traverseVisible(mesh => {
    if (!mesh.isMesh || !mesh.material || Array.isArray(mesh.material)) return;
    const key = shape(mesh);
    if (seen.has(key) || mesh.frustumCulled && !frustum.intersectsObject(mesh)) return;
    seen.add(key);
    batch.children.push(mesh); // Borrowed for traversal, never reparented.
  });
  const count = batch.children.length;
  if (count) compile(batch, view);
  batch.children = [];
  return count;
}
