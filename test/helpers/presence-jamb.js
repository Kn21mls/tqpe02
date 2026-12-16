import {Vector3} from 'three';

// A clear, flat landing. A jamb covers only the end of the first eligible
// lateral stride. Switch the sightline after admission to test moving cover.
export function jamb(camera, floor = null, occlusion = () => 'normal') {
  const lateral = new Vector3(.79 * Math.tan(Math.PI / 5) * camera.aspect, 0, -1)
    .normalize().applyAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
  const mask = {material:{transparent:false, opacity:1, visible:true}};
  return (p, d, length) => {
    if (d.y === -1) return {point:new Vector3(p.x, 0, p.z), object:floor};
    if (p !== camera.position || length < 5) return null;
    const mode = occlusion(), y = p.y + d.y * length;
    if (mode === 'all' || mode === 'chest' && y > 1 && y < 1.4 ||
        mode === 'normal' && d.dot(lateral) * length > .58) {
      return {point:p.clone().addScaledVector(d, 4), object:mask};
    }
    return null;
  };
}
