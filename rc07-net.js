import {BoxGeometry, Vector3} from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {splitParts} from './doors.js';

// RC07 packed this net in world coordinates, coarser than the thread
// thickness. Some strands vanished, others grew nearly 8 mm wide.
// Restore the weave between the original ends, not from scene coordinates.
export function restoreTableNet(net, markings) {
  if (!net || !markings || net.geometry.index?.count !== 108 * 36) return;
  const threads = splitParts(net);
  const rows = threads.filter(({bounds: b}) => b.max.z - b.min.z > 1.6);
  const columns = threads.filter(({bounds: b}) => b.max.y - b.min.y > .13);
  if (rows.length !== 8 || columns.length !== 100 || threads.length !== 108) return;
  const {min, max} = rows[0].bounds;
  const band = splitParts(markings).find(({bounds: b, points}) =>
    points.length === 34 && b.min.z === min.z && b.max.z === max.z && b.min.y > max.y);
  if (!band) return;
  const seam = new Map();
  for (const {z, y} of band.points) seam.set(z, Math.min(y, seam.get(z) ?? Infinity));
  const edge = [...seam].sort(([a], [b]) => a - b);
  if (edge.length !== 17) return;

  const dx = max.x - min.x, dz = max.z - min.z;
  const angle = -Math.atan2(dz, dx);
  // The cross threads are square in section, set on a diagonal.
  const width = (max.y - min.y) * Math.SQRT1_2;
  const boxes = rows.map(({bounds}) => {
    const centre = bounds.getCenter(new Vector3());
    return new BoxGeometry(Math.hypot(dx, dz), width, width)
      .rotateX(Math.PI / 4).rotateY(angle).translate(centre.x, centre.y, centre.z);
  });
  const bottom = columns[0].bounds.min.y;
  let j = 1;
  for (let i = 0; i < columns.length; i++) {
    const t = i / (columns.length - 1);
    const z = min.z + t * dz;
    while (z > edge[j][0]) j++;
    const [z0,y0] = edge[j-1], [z1,y1] = edge[j];
    const top = y0 + (y1-y0) * (z-z0) / (z1-z0);
    boxes.push(new BoxGeometry(width, top-bottom, width)
      .rotateY(angle + Math.PI / 4).translate(min.x + t*dx, (top+bottom)/2, z));
  }
  const restored = mergeGeometries(boxes);
  restored.deleteAttribute('uv');
  restored.computeBoundingBox();
  restored.computeBoundingSphere();
  net.geometry = restored;

  // Straighten only the header tape in plan. Keep the authored sag and
  // all markings on the playing surface. Runs before BVH creation.
  const g = markings.geometry, p = g.attributes.position;
  for (const i of new Set(band.triangles)) p.setX(i, min.x + (p.getZ(i)-min.z)*dx/dz);
  p.needsUpdate = true;
  g.computeBoundingBox();
  g.computeBoundingSphere();
}
