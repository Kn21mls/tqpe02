import {Vector3} from 'three';

const down = new Vector3(0, -1, 0);
const headings = [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([x, z]) => new Vector3(x, 0, z));
const offsets = [0, -1.5, 1.5, -3, 3, -4.5, 4.5, -6, 6];

export function findSchoolPanelSites(spawns, hit) {
  const candidates = [];
  for (const spawn of spawns) {
    const base = new Vector3().fromArray(spawn.position);
    const sites = [];
    for (const x of offsets) for (const z of offsets) {
      const probe = base.clone().add(new Vector3(x, 0, z));
      const floor = hit(probe, down, 2.4);
      if (!floor || Math.abs(floor.point.y - base.y + 1.52) > .65) continue;
      const centre = floor.point.clone().add(new Vector3(0, 1.25, 0));
      for (const direction of headings) {
        const face = hit(centre, direction, 1.65);
        if (!face || face.distance < .55 || !face.object?.material?.name ||
            !/wall|column|plaster|concrete|brick|gypsum|granite/i.test(face.object.material.name)) continue;
        const tangent = new Vector3(direction.z * .24, 0, -direction.x * .24);
        const probes = [new Vector3(0, .25, 0), new Vector3(0, -.25, 0), tangent, tangent.clone().negate()];
        if (!probes.every(offset => {
          const edge = hit(centre.clone().add(offset), direction, face.distance + .07);
          return edge && Math.abs(edge.distance - face.distance) < .07;
        })) continue;
        sites.push({position: face.point.clone().addScaledVector(direction, -.083),
          yaw: Math.atan2(-direction.x, -direction.z), mounted: true});
      }
    }
    if (sites.length) candidates.push(sites);
  }
  return candidates;
}

export function pickSchoolPanels(sitesByArea, random = Math.random) {
  const candidates = sitesByArea.slice();
  const selected = [];
  while (selected.length < 3 && candidates.length) {
    const index = Math.floor(random() * candidates.length);
    const [sites] = candidates.splice(index, 1);
    const available = sites.filter(site => selected.every(other => site.position.distanceTo(other.position) >= 6));
    if (available.length) selected.push(available[Math.floor(random() * available.length)]);
  }
  return selected;
}
