import {Matrix3, Raycaster, Vector3} from 'three';

// Query only the already selected moving prop. A thin frame, empty space or
// sharply different adjoining face must not become a made-up hand placement.
export function createGripSurfaceProbe() {
  const ray = new Raycaster();
  const tangent = new Vector3(), origin = new Vector3(), toward = new Vector3(), face = new Vector3();
  const normalMatrix = new Matrix3(), intersections = [];
  return function braceContacts(parts, contact, normal, right, accept = null, normals = null) {
    if (!parts?.length || normal.lengthSq() < .5) return {left: null, right: null};
    tangent.copy(right).addScaledVector(normal, -right.dot(normal));
    if (tangent.lengthSq() < .04) return {left: null, right: null};
    tangent.normalize();
    toward.copy(normal).negate();
    ray.near = 0;
    ray.far = .245;
    function onSide(sign, side) {
      for (const cm of [.18, .14, .10]) {
        origin.copy(contact).addScaledVector(tangent, cm * sign).addScaledVector(normal, .12);
        ray.set(origin, toward);
        intersections.length = 0;
        ray.intersectObjects(parts, false, intersections);
        // Do not reach through another face of the same mesh to find one
        // whose normal happens to match the starting contact.
        const first = intersections[0];
        if (!first?.face || Math.abs(first.distance - .12) > .105) continue;
        face.copy(first.face.normal).applyNormalMatrix(normalMatrix.getNormalMatrix(first.object.matrixWorld));
        if (face.dot(normal) < .55 || (accept && !accept(first.point))) continue;
        if (normals) normals[side] = face.clone().normalize();
        return first.point;
      }
      return null;
    }
    return {left: onSide(1, 'left'), right: onSide(-1, 'right')};
  };
}
