// This virtual classroom was measured on the checked-in current school model.
// u/v are the two diagonal room axes, not a camera effect or a proxy wall.
// Keep the corridor edge soft so its still-lit panels can read through the door.
const bounds = Object.freeze({u0: -20.83, u1: -9.48, v0: 37.8, v1: 67.58, floor: 3.56, ceiling: 6.87});
const q = x => x.toFixed(3);
export function physicsClassroomFootprint(x, z) {
  const u = x - z, v = x + z;
  return u >= bounds.u0 - .16 && u <= bounds.u1 + .13 && v >= bounds.v0 - .19 && v <= bounds.v1 + .16;
}
export const classroomEveningFunctions = `
  float eveningPhysicsFootprint(vec2 at) {
    float u = at.x - at.y, v = at.x + at.y;
    return step(${q(bounds.u0 - .16)},u)*step(u,${q(bounds.u1 + .13)})
         * step(${q(bounds.v0 - .19)},v)*step(v,${q(bounds.v1 + .16)});
  }
  float eveningPhysicsRoom(vec3 p) {
    if (p.y < ${q(bounds.floor)} || p.y > ${q(bounds.ceiling)}) return 0.;
    return eveningPhysicsFootprint(p.xz)*(1.-smoothstep(-11.16,-9.43,p.x-p.z));
  }
`;
export function addClassroomEvening(shader) {
  // Reflective materials wrap the floor/ambient shader by prepending a
  // consumer of this helper. Move the single original definition ahead of
  // every wrapper; merely deduplicating it leaves a call before declaration.
  shader.fragmentShader = classroomEveningFunctions +
    shader.fragmentShader.replace(classroomEveningFunctions, '');
}
