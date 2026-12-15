import {BufferAttribute, Vector3} from 'three';

// The legacy NIS student rigs use one skin primitive for hands, face and
// neck, plus a separate hair primitive. v1 and v2 share the topology but not
// the packed joint indices. Verify the authored bind-space regions, not the
// animation or the bone names, before removing local triangles.
function maskLegacyHead(root) {
  let skin, hair;
  let recognized = true;
  root.updateMatrixWorld(true);
  root.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return;
    if (mesh.material.name === 'skin') {
      if (skin) recognized = false;
      skin = mesh;
    } else if (mesh.material.name === 'hair') {
      if (hair) recognized = false;
      hair = mesh;
    }
  });
  const source = skin?.geometry;
  if (!recognized || source?.groups.length !== 0 || source.index?.count !== 1428 ||
      source.attributes.position?.count !== 248 || hair?.geometry.index?.count !== 1164 ||
      hair.geometry.attributes.position?.count !== 202) return null;

  const point = new Vector3();
  const skinPositions = source.attributes.position;
  const upper = new Uint8Array(skinPositions.count);
  let handVertices = 0;
  for (let i = 0; i < upper.length; i++) {
    const {y} = point.fromBufferAttribute(skinPositions, i).applyMatrix4(skin.matrixWorld);
    if (y >= 1.47 && y <= 1.79) upper[i] = 1;
    else if (y >= .69 && y <= .86) handVertices++;
    else return null;
  }
  if (handVertices !== 84) return null;
  const hairPositions = hair.geometry.attributes.position;
  for (let i = 0; i < hairPositions.count; i++) {
    const {y} = point.fromBufferAttribute(hairPositions, i).applyMatrix4(hair.matrixWorld);
    if (!(y >= 1.47 && y <= 1.79)) return null;
  }

  const index = source.index;
  const kept = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    if (upper[a] !== upper[b] || upper[b] !== upper[c]) return null;
    if (!upper[a]) kept.push(a, b, c);
  }
  if (kept.length === 0 || kept.length === index.count) return null;

  // Only the 248-vertex skin primitive is copied; neither the shared geometry
  // nor the full model seen by another player is changed.
  const geometry = source.clone();
  geometry.setIndex(new BufferAttribute(index.array.constructor.from(kept), 1));
  skin.geometry = geometry;
  hair.visible = false;
  return () => geometry.dispose();
}

// V3 keeps hands and facial details in separate primitives. Hide only the local
// clone. Refuse mixed or incomplete rigs rather than rendering face fragments.
export function maskFirstPersonHead(root) {
  root.updateMatrixWorld(true);
  const parts = new Map();
  let duplicate = false;
  root.traverse(part => {
    if (!part.isSkinnedMesh) return;
    if (parts.has(part.material.name)) duplicate = true;
    parts.set(part.material.name, part);
  });
  if (duplicate) return null;
  let dispose;
  if (parts.has('face') || parts.has('features')) {
    const head = ['hair', 'face', 'features'];
    const required = [...head, 'skin', 'jacket', 'trousers', 'shoes', 'shirt', 'tie', 'badge'];
    if (parts.size !== required.length || !required.every(name => parts.has(name))) return null;
    const p = new Vector3();
    for (const name of [...head, 'skin']) {
      const mesh = parts.get(name);
      const {position} = mesh.geometry.attributes;
      if (!position?.count) return null;
      for (let i = 0; i < position.count; i++) {
        const {y} = p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
        if (!(name === 'skin' ? y > .67 && y < .89 : y > 1.47 && y < 1.80)) return null;
      }
    }
    for (const name of head) parts.get(name).visible = false;
    dispose = () => {};
  } else {
    dispose = maskLegacyHead(root);
    if (!dispose) return null;
  }
  // Only local, independently cloned materials get the near-view treatment.
  root.traverse(part => {
    if (part.isSkinnedMesh && ['shoes', 'trousers'].includes(part.material.name)) {
      finishFirstPersonLegs(part.material, part.matrixWorld.clone());
    }
  });
  return dispose;
}

// Shift the stance under the lens without drawing shoulders over the near plane.
// This same setback is included in the floor probes for the feet on stairs.
export const standingBodyRear = .235;
export function firstPersonBodyRear(crouchWeight, recovering = false) {
  // Leave space between the lens and the jacket even when the camera lowers
  // faster than the crouching articulation. Shoes remain below the viewpoint.
  return standingBodyRear + .18 * crouchWeight + (recovering ? .12 : 0);
}

// The get-up camera glides from the fallen head to the standing position.
// Its horizontal offset is visual, not a movement of the collision capsule.
export function withFirstPersonRecoveryAnchor(root, offset, render) {
  if (!root.visible || (offset.x === 0 && offset.z === 0)) return render();
  const {x, z} = root.position;
  root.position.x += offset.x;
  root.position.z += offset.z;
  try {
    return render();
  } finally {
    root.position.x = x;
    root.position.z = z;
    root.updateMatrixWorld(true);
  }
}

// Details in the rest pose follow the skinned legs, including on stairs. No
// external texture downloads, added geometry, draw calls or per-frame updates.
const trousers = `
  float seam = abs(abs(p.x) - .095);
  float crease = exp(-seam * 105.) * (1. - smoothstep(-.054, -.024, p.z));
  float joint = 1. - smoothstep(.025, .18, abs(p.y - .49));
  float cuff = 1. - smoothstep(.002, .006 + aa, abs(p.y - .104));
  float folds = sin(90. * p.y + 33. * p.z + 12. * p.x);
  float pattern = .17 * joint * folds + .13 * crease - .26 * cuff;
  diffuseColor.rgb *= 1.05 + pattern + .18 * smoothstep(.08,.6,p.y);
`;
const shoes = `
  float x = abs(p.x) - .095;
  float t = -p.z;
  float cap = 1. - smoothstep(.001, .002 + aa, abs(t - .135 + x*x*3.));
  float vamp = 1. - smoothstep(.019, .026, abs(x));
  float tongue = vamp * (1. - smoothstep(.03, .041, abs(t - .087)));
  float leather = smoothstep(.014,.03,p.y);
  float raised = smoothstep(.049,.08,p.y);
  vec3 upper = diffuseColor.rgb * (.66 + .28*raised - .29*cap - .24*tongue);
  // Edge piping and four pairs of crossing, slightly warm grey laces.
  float trim = 1. - smoothstep(.001, .003 + aa, abs(abs(x) - .024));
  upper *= 1. + .24 * trim * raised;
  vec2 lace = fract((t + vec2(x, -x)*.35) / .018) - .5;
  float crossing = min(abs(lace.x), abs(lace.y)) * .018;
  float laces = (1. - smoothstep(.001,.0025 + aa,crossing)) * tongue * raised;
  upper = mix(upper,vec3(.39,.36,.30),laces * (1. - smoothstep(.005,.015,aa)));
  diffuseColor.rgb = mix(vec3(.23,.22,.20),upper,leather);
`;

function finishFirstPersonLegs(material, bind) {
  const key = material.customProgramCacheKey, compile = material.onBeforeCompile;
  const pattern = material.name === 'shoes' ? shoes : trousers;
  material.customProgramCacheKey = () => key.call(material) + '-first-person-' + material.name;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.uniforms.legBind = {value:bind};
    shader.vertexShader = 'varying vec3 legRest; uniform mat4 legBind;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n legRest = (legBind * vec4(position,1.)).xyz;');
    shader.fragmentShader = 'varying vec3 legRest;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', '#include <color_fragment>\n{ vec3 p = legRest; float aa = max(.0005, fwidth(p.z));' + pattern + '}');
  };
}
