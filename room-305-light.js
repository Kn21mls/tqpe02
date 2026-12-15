import {Box3, Vector3} from 'three';

// In RC07 the classroom is rotated 45° in plan. Both existing switches beside
// the door share a circuit. Their rocker faces are at (u, y, w) = (55.795 /
// 55.925, 9.396, 3.792); no invisible collider or extra geometry is needed.
const k = Math.SQRT1_2;
const position = new Vector3((55.86 - 3.79) * k, 9.396, (55.86 + 3.79) * k);

// Add a soft pool under each of the nine panels, plus diffuse wall return.
// Clip to the actual stepped outline of room_305_floor, not its world AABB:
// even shared, instanced and movable receivers must stay dark in the hall.
const lightChunk = `
  if (power305 > 0.) {
    vec3 p = cameraPosition - (vec4(vViewPosition, 0.) * viewMatrix).xyz;
    vec2 uv305 = vec2(p.x + p.z, p.z - p.x) * .70710678;
    float edge305 = uv305.x < 52.26 ? 3.115 : uv305.x > 58.06 ? 3.475 : 3.86;
    if (p.y >= 7.64 && p.y <= 11. && uv305.x >= 51.34 && uv305.x <= 58.50 &&
        uv305.y >= -3.35 && uv305.y <= edge305) {
      vec2 grid = (uv305 - vec2(54.815, .25)) / vec2(2.21, 2.308);
      vec2 delta = (clamp(floor(grid + .5), -1., 1.) - grid) * vec2(2.21, 2.308);
      vec3 n305 = inverseTransformDirection(normal, viewMatrix);
      float falloff = 1. / (1. + .38 * dot(delta, delta));
      float bounce = .19 + .10 * falloff;
      float direct = max(n305.y, 0.) * (.29 + .18 * falloff);
      vec3 flux305 = vec3(1., .972, .907) * (bounce + direct);
      reflectedLight.indirectDiffuse += material.diffuseColor * flux305;
      reflectedLight.indirectSpecular += material.specularColor * flux305 * .3;
    }
  }
  #include <aomap_fragment>`;

function patchReceiver(material, power) {
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.customProgramCacheKey = () => key.call(material) + '-room-305';
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.uniforms.power305 = power;
    shader.fragmentShader = 'uniform float power305;\n' +
      shader.fragmentShader.replace('#include <aomap_fragment>', lightChunk);
  };
  material.needsUpdate = true;
}

// rc07.readGeometry verifies the complete binary against the map digest.
export function createRoom305Light(model, map) {
  const room = map.operatorsReview;
  if (room?.roomId !== 'room.305') return null;
  const bounds = new Box3(new Vector3(...room.bounds.min), new Vector3(...room.bounds.max)).expandByScalar(.02);
  const box = new Box3(), materials = new Set(), fixtures = new Set();
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    const shape = mesh.isInstancedMesh ? mesh : mesh.geometry;
    if (!shape.boundingBox) shape.computeBoundingBox();
    if (!box.copy(shape.boundingBox).applyMatrix4(mesh.matrixWorld).intersectsBox(bounds)) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!material.isMeshStandardMaterial || material.transparent) continue;
      if (material.name === 'nis305_fixture_unlit') fixtures.add(material);
      else materials.add(material);
    }
  });
  if (!fixtures.size) return null;
  const power = {value:0};
  for (const material of materials) patchReceiver(material, power);
  for (const lamp of fixtures) lamp.emissive.setHex(0xfff8ed);
  function set(on) {
    power.value = on ? 1 : 0;
    for (const lamp of fixtures) lamp.emissiveIntensity = on ? 2.6 : 0;
  }
  set(false);
  const direction = new Vector3(), offset = new Vector3();
  return {
    position,
    get on() { return !!power.value; },
    // Same stepped footprint as the lighting shader, not the world AABB.
    // The hall and the floor below keep their own acoustics.
    unlitAt(point) {
      if (power.value || !bounds.containsPoint(point)) return false;
      const u = (point.x + point.z) * k, w = (point.z - point.x) * k;
      const edge = u < 52.26 ? 3.115 : u > 58.06 ? 3.475 : 3.86;
      return u >= 51.34 && u <= 58.50 && w >= -3.35 && w <= edge;
    },
    toggle() { set(!power.value); },
    reset() { set(false); },
    aimed(camera, hit) {
      const eye = camera.position;
      if ((eye.z - eye.x) * k >= 3.79) return false; // never through the wall
      const distance = offset.subVectors(position, eye).length();
      if (distance > 1.8 || distance < .05) return false;
      const along = camera.getWorldDirection(direction).dot(offset);
      if (along <= 0 || distance * distance - along * along > .17 ** 2) return false;
      return !hit(eye, offset.normalize(), distance - .015);
    },
  };
}
