import {Sphere} from 'three';

// Door handles, keyways and wall labels at the far end of a corridor are a
// couple of pixels wide and still cost a whole draw each. Leave them out of
// the picture until they are large enough to be noticed.
const smallestPixels = {potato: 6, low: 5, adaptive: 5, medium: 2.5};
const largestRadius = .6;

export function createFarDetails(meshes) {
  const parts = [], sphere = new Sphere();
  for (const mesh of meshes) {
    if (!mesh.geometry || mesh.isInstancedMesh || mesh.isSkinnedMesh || !mesh.frustumCulled || mesh.children.length) continue;
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    sphere.copy(mesh.geometry.boundingSphere).applyMatrix4(mesh.matrixWorld);
    if (!(sphere.radius > 0 && sphere.radius <= largestRadius)) continue;
    parts.push({mesh, geometry: mesh.geometry, x: sphere.center.x, y: sphere.center.y, z: sphere.center.z, size: sphere.radius * 2, away: false});
  }
  const hidden = [];
  return {
    parts: parts.length,
    begin(camera, quality, height) {
      const pixels = smallestPixels[quality];
      if (!pixels) return;
      const {x, y, z} = camera.position;
      // Distance at which one metre covers the smallest size worth drawing.
      const reach = height / (2 * Math.tan(camera.fov * Math.PI / 360) / camera.zoom) / pixels;
      for (const part of parts) {
        const {mesh} = part;
        // The first piece taken off its place no longer matches these bounds.
        if (!mesh.visible || mesh.geometry !== part.geometry) continue;
        const dx = part.x - x, dy = part.y - y, dz = part.z - z;
        // A little slack: a part on the border must not blink with every step.
        const limit = part.size * reach * (part.away ? .9 : 1.05);
        part.away = dx * dx + dy * dy + dz * dz > limit * limit;
        if (part.away) { mesh.visible = false; hidden.push(mesh); }
      }
    },
    end() {
      for (const mesh of hidden) mesh.visible = true;
      hidden.length = 0;
    },
  };
}
