import {Vector3} from 'three';

const upDot = .98;
const minArea = .10;
const heightBand = .015;
const down = new Vector3(0, -1, 0);

// Diagnostic for the standard student sit-chair rig, not a source of runtime seat IDs.
// The furniture scanner proves that parts may move together, not that they form a seat.
export function auditChairSeatGeometry(entries, hit) {
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  const normal = new Vector3(), edge = new Vector3(), target = new Vector3();
  const point = (out, part, i) => out.fromBufferAttribute(
    part.mesh.geometry.attributes.position, i).applyMatrix4(part.matrix);
  return entries.filter(entry => entry.family === 'chair').map(({id, parts}) => {
    const wood = parts.filter(part => /^chair_beech(?:\.\d+)?$/.test(part.mesh.material?.name ?? '') && part.triangles?.length);
    const upward = [];
    for (const part of wood) {
      for (let i = 0; i < part.triangles.length; i += 3) {
        point(a, part, part.triangles[i]);
        point(b, part, part.triangles[i + 1]);
        point(c, part, part.triangles[i + 2]);
        normal.subVectors(b, a).cross(edge.subVectors(c, a));
        const twiceArea = normal.length();
        if (twiceArea < 1e-7 || normal.y < upDot * twiceArea) continue;
        if (Math.max(a.y, b.y, c.y) - Math.min(a.y, b.y, c.y) > heightBand) continue;
        const centre = a.clone().add(b).add(c).multiplyScalar(1 / 3);
        upward.push({part, centre, area: twiceArea / 2});
      }
    }
    // Only count triangles on the same connected piece at approximately the same
    // height. Two partial pieces at matching heights are not one valid surface.
    const planes = [];
    for (const {part, centre, area} of upward) {
      let plane = planes.find(item => item.part === part && Math.abs(item.y - centre.y) <= heightBand);
      if (!plane) planes.push(plane = {part, y: centre.y, area: 0, weighted: new Vector3()});
      plane.area += area;
      plane.weighted.addScaledVector(centre, area);
    }
    const supports = planes.filter(plane => plane.area >= minArea);
    if (supports.length !== 1) return {id, issues: [supports.length ? 'ambiguous-support' : 'no-seat-surface']};
    const support = supports[0];
    const centre = support.weighted.divideScalar(support.area);
    const issues = [];
    // Even allowing welded wooden pieces, a chair back must extend above the seat.
    const rise = Math.max(...wood.map(part => part.box.max.y)) - centre.y;
    if (rise < .18) issues.push('missing-back-above-seat');
    // Probe outside a compact chair, below the support. Four directions and
    // conservative minimum floor avoid mistaking a nearby tabletop for the floor.
    const floors = [];
    for (const [x, z] of [[-.42, 0], [.42, 0], [0, -.42], [0, .42]]) {
      const floor = hit(target.copy(centre).add(edge.set(x, -.10, z)), down, 1.2)?.point?.y;
      if (Number.isFinite(floor)) floors.push(floor);
    }
    if (floors.length < 3) issues.push('unverified-floor');
    const height = floors.length < 3 ? null : centre.y - Math.min(...floors);
    if (height !== null && (height < .30 || height > .60)) issues.push('height-outside-chair-range');
    if (!issues.length) issues.push('requires-orientation-and-egress-review');
    return {id, supportArea: +support.area.toFixed(3), height: height === null ? null : +height.toFixed(3),
      backRise: +rise.toFixed(3), issues};
  }).sort((a, b) => a.id.localeCompare(b.id));
}
