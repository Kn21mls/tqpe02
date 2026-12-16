import {Box3, Matrix4, Vector3} from 'three';
import {roomDoorKeys} from '../doors.js';

// Legacy stores world-axis boxes even for diagonal leaves. A rotated
// 4 cm panel can become a solid 63 cm block. Use the real indexed panel
// vertices and the authored pivot, never the entire shared vertex buffer.
// The packed cache, mesh transforms, IDs and signed angles remain unchanged.
const pin = '6dc2485afc940c8196c0ac0f2bd20d9c53619b3246771721ca3e0ecee63f19d6';
export function fitLegacyDoors(map, interactions, doors) {
  if (map.version !== pin) return interactions;
  const keys = roomDoorKeys(doors);
  const panels = new Set(['door_oak', 'kz_door_light', 'kz_door_wc']);
  function fit(row) {
    const hinge = keys.get(row.key);
    const closed = new Matrix4().fromArray(row.matrix);
    if (!hinge || row.pair || !closed.equals(hinge.matrixWorld)) return row;
    const parts = hinge.children.filter(m => panels.has(m.material?.name));
    if (parts.length !== 1 || !parts[0].geometry.index) return row;
    const {min, max} = row;
    if (Math.min(max[0]-min[0], max[2]-min[2]) < .08) return row;
    const x = min[0]+max[0], z = min[2]+max[2];
    closed.multiply(new Matrix4().makeRotationY(-Math.atan2(z,x)));
    const panel = parts[0], {index, attributes} = panel.geometry;
    const toFrame = closed.clone().invert().multiply(panel.matrixWorld);
    const box = new Box3(), point = new Vector3();
    for (let i=0; i<index.count; i++) {
      point.fromBufferAttribute(attributes.position, index.getX(i)).applyMatrix4(toFrame);
      box.expandByPoint(point);
    }
    const size = box.getSize(point);
    if (size.x < .75 || size.x > 1.4 || size.y < 1.95 || size.y > 2.06 ||
        size.z < .025 || size.z > .075 || Math.abs(box.min.x) > .02 ||
        box.min.z >= 0 || box.max.z <= 0) return row;
    return {...row, matrix:closed.toArray(), min:box.min.toArray(), max:box.max.toArray()};
  }
  return {...interactions, doors:interactions.doors.map(fit)};
}
