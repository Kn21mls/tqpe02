import {Box3, Vector3} from 'three';
import {splitParts} from './doors.js';

// The three perforated lockers at the marked end of the virtual lounge.
// Two packed steel components and three separate face materials form one
// visible bank. Only exact RC07 parts may be removed; neighboring walls,
// frame, door and plinth all keep their existing render and collision data.
const target = [
  ['locker_steel',    12, [81.953125,3.6201171875,34.3515625],[82.5859375,5.4501953125,34.984375]],
  ['locker_steel',    24, [82.2421875,3.6201171875,33.78125],[83.15625,5.4501953125,34.703125]],
  ['locker_door',      2, [82.8828125,3.66015625,34.1484375],[83.1484375,5.41015625,34.4140625]],
  ['locker_door_1',    2, [82.6015625,3.66015625,34.4296875],[82.859375,5.41015625,34.6953125]],
  ['locker_door_2',    2, [82.3203125,3.66015625,34.7109375],[82.578125,5.41015625,34.9765625]],
].map(([material, faces, lo, hi]) => ({material, faces,
  bounds:new Box3(new Vector3(...lo),new Vector3(...hi))}));
const materials = new Set(target.map(t => t.material));
const area = new Box3();
for (const t of target) area.union(t.bounds);
const complete = new WeakSet();
const close = (a,b) => a.distanceToSquared(b) < .0001 ** 2;
const faceKey = (a,b,c) => a + ':' + b + ':' + c;

export function removeMarkedLoungeLockerBank(scene) {
  if (complete.has(scene)) return true;
  scene.updateMatrixWorld(true);
  const seen = new Set(), edits = [];
  let ambiguous = false;
  scene.traverse(mesh => {
    const material = mesh.material?.name;
    if (!mesh.isMesh || mesh.isInstancedMesh || !mesh.geometry.index || !materials.has(material)) return;
    const g = mesh.geometry;
    g.computeBoundingBox();
    if (!g.boundingBox.clone().applyMatrix4(mesh.matrixWorld).intersectsBox(area)) return;
    const drop = new Set();
    for (const part of splitParts(mesh)) {
      const b = part.bounds.clone().applyMatrix4(mesh.matrixWorld);
      const match = target.find(t => t.material === material && t.faces*3 === part.triangles.length
        && close(t.bounds.min,b.min) && close(t.bounds.max,b.max));
      if (!match) continue;
      if (seen.has(match)) ambiguous = true;
      seen.add(match);
      const tri = part.triangles;
      for (let i = 0; i < tri.length; i += 3) drop.add(faceKey(tri[i],tri[i+1],tri[i+2]));
    }
    if (drop.size) edits.push([mesh,drop]);
  });
  if (ambiguous || seen.size !== target.length) return false;
  for (const [mesh,drop] of edits) {
    const tri = mesh.geometry.index.array;
    const keep = [];
    for (let i = 0; i < tri.length; i += 3) {
      if (!drop.has(faceKey(tri[i],tri[i+1],tri[i+2]))) keep.push(tri[i],tri[i+1],tri[i+2]);
    }
    const geometry = mesh.geometry.clone();
    geometry.setIndex(keep);
    mesh.geometry = geometry;
  }
  complete.add(scene);
  return true;
}
