// Experimental planar footprint for the measured level-2 school gallery.
// Opt-in only. Flat floor shading; no framebuffer, geometry or glass changes.
import {corridorFade} from './corridor-lights.js';
import {MathUtils,Vector4} from 'three';

const hosts = new Set(['localhost', '127.0.0.1', '[::1]']);
export const glossLabRequested = (host, search) =>
  hosts.has(host) && new URLSearchParams(search).get('floorGlossLab') === '1';
export const glossLabAvailable = (solo, multiplayer, quality) =>
  solo === true && !multiplayer && quality !== 'potato';

// Measured downward face centers on d61c2ff1, all visible kz_led_panel_600_on.
export const glossFixtures = [[87.38, 6.587, 42.88], [89.06, 6.587, 44.56],
  [90.74, 6.587, 46.24], [94.16, 6.587, 49.66]];
const sampler = glossFixtures.map(([x, y, z]) => `vec3(${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)})`).join(',');
export const glossLabViews = Object.freeze({
  locker: [[86.09,5.20,41.19],[97.26,4.95,52.36]],
  reverse: [[92.60,5.20,47.80],[84.80,4.75,40.30]],
  classroom: [[82,5.18,33],[81.05,4.80,26]],
});

// Restore the original shader/key outside the opted-in Solo Free path. Attach
// to the named existing floor only; leave the glass and floor collision alone.
export function glossFixturePower([x,y,z], cue = corridorFade.value) {
  let loss = 0;
  for (const current of cue) {
    if (!current.w || Math.abs(current.y-y) >= .38) continue;
    const near = 1 - MathUtils.smoothstep(Math.hypot(current.x-x,current.z-z),.35,.94);
    const height = 1 - MathUtils.smoothstep(Math.abs(current.y-y),.16,.38);
    loss = Math.max(loss, current.w * near * height);
  }
  return 1 - MathUtils.clamp(loss,0,1);
}
export function createFloorGlossLab(model) {
  const saved = new Map(), powers = {value:new Vector4(1,1,1,1)};
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (mat?.name === 'floor_f2') saved.set(mat,[mat.onBeforeCompile,mat.customProgramCacheKey]);
    }
  });
  let enabled = false;
  return {setEnabled(next) {
    if (next) for (let i=0; i<glossFixtures.length; i++) powers.value.setComponent(i,glossFixturePower(glossFixtures[i]));
    if (enabled === next) return;
    enabled = next;
    for (const [material,[compile,key]] of saved) {
      material.onBeforeCompile = enabled ? function(shader, renderer) {
        compile.call(this, shader, renderer);
        shader.uniforms.glossPowers = powers;
        shader.fragmentShader = patchFloorGloss(shader.fragmentShader);
      } : compile;
      material.customProgramCacheKey = enabled ? () => key.call(material) + '|floor-gloss-lab-v1' : key;
      material.needsUpdate = true;
    }
  }};
}

export function patchFloorGloss(source) {
  const marker = 'float panel = 0.;';
  if (!source.includes(marker) || !source.includes('floorStretch')) return source;
  const helper = `
  uniform vec4 glossPowers;
  const vec3 glossFixtures[4] = vec3[4](${sampler});
  float glossMask(vec3 p) {
    // Same unbroken, diagonal, flat locker aisle. Maintain taper before walls
    // and doorway intersections, and fade out at the ends of the survey.
    vec2 alongAndAcross = vec2(p.x + p.z, p.x - p.z);
    vec2 enter = smoothstep(vec2(127.,43.90), vec2(128.1,44.28), alongAndAcross);
    vec2 leave = 1. - smoothstep(vec2(143.,45.1), vec2(144.1,45.52), alongAndAcross);
    return enter.x * enter.y * leave.x * leave.y * (1. - smoothstep(.035,.09,abs(p.y - 3.60)));
  }
  float glossFootprints(vec3 p, vec3 ray, vec2 along, float rough) {
    vec2 across = vec2(along.y, -along.x);
    float travel = (6.587 - p.y) / max(.025,ray.y);
    if (ray.y < .025 || travel > 17.) return 0.;
    vec2 at = p.xz + ray.xz * travel;
    float growth = min(travel * (.027 + rough * .034), .57);
    float peak = 0.;
    for (int i=0; i<4; i++) {
      vec2 d = at - glossFixtures[i].xz;
      vec2 uv = vec2(dot(d,along),dot(d,across));
      // Long burnished lobe along the view ray, narrow cross-floor glint.
      // Inner footprint holds a soft panel silhouette and never turns mirror sharp.
      vec2 radius = vec2(1.34 + growth * 8.4, .26 + growth * .41);
      vec2 shape = uv / radius;
      float lobe = 1. - smoothstep(.02, 1., dot(shape,shape));
      peak = max(peak, lobe * glossPowers[i] / (1. + growth * 1.6));
    }
    return peak * (1. - smoothstep(9.,17.,travel));
  }
  `;
  return helper + source.replace(marker, `float panel = 0.;
    float localGloss = glossMask(panelWorld) * smoothstep(.96,.99,reflectNormal.y);
    if (localGloss > .999) {
      // Bypass atlas sampling for the surveyed, fully covered region.
      panel = glossFootprints(panelWorld, reflected, floorAlong, floorRough);
    } else
  `).replace('float grazing =',`
    if (localGloss > 0. && localGloss < .999) {
      panel = mix(panel, glossFootprints(panelWorld, reflected, floorAlong, floorRough), localGloss);
    }
    // Existing reflection strength/Fresnel remain; the measured patch gets a bounded
    // low-Fresnel toe so glints are readable before the horizon.
    outgoingLight += vec3(1.,.985,.959) * min(panel * localGloss * .011, .0055);
    float grazing =
  `);
}
