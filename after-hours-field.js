import {Box3, DataTexture, LinearFilter, Matrix4, Vector3, Vector4} from 'three';
import {corridorFixtureMaterial} from './corridor-lights.js';

// One RGBA lookup per receiver. R = pools, G = window spill, B = empty
// classroom coverage, A = static contact. Rebuild from the loaded school,
// before doors are split and movable furniture is registered. No mesh IDs.
const width = 560,
  rows = 392,
  scale = 4;
const dusk = {value: 0};
const sheet = {value: null},
  threshold = {value: new Vector4()};
export const disturbance = {value: new Vector4()};
const storey = (y) => (y < 3.35 ? 0 : y < 7.5 ? 1 : 2);
const at = (x, z, l) => 4 * ((l * rows + z) * width + x);
const category = (name) => {
  if (corridorFixtureMaterial(name)) return 'panel';
  if (/^room_(lab|class|it|service|admin|305_floor)/.test(name)) return 'room';
  if (
    /^(roller_blind|vertical_blind|blind_white|stair_blind|curtain_cream|blinds_pink|window_glass|blind$)/.test(
      name
    )
  )
    return 'window';
  if (/^pot_(beige|white|terracotta|brown)/.test(name)) return 'pot';
  if (/^locker_steel|сталь шкафчиков/.test(name)) return 'locker';
  if (/Тёплая нить/.test(name)) return 'pendant';
  if (/^door_glass/.test(name)) return 'door';
};

export function buildEveningField(model) {
  const landmarks = new Map();
  const bytes = new Uint8Array(width * rows * 3 * 4);
  const anchors = [],
    bulbs = [],
    visited = new Set();
  function stamp(p, level, ch, radius, gain) {
    const x = p.x * scale - 0.5,
      z = p.z * scale - 0.5,
      r = radius * scale;
    for (let j = Math.max(0, Math.ceil(z - r)); j <= Math.min(rows - 1, z + r); j++) {
      for (let i = Math.max(0, Math.ceil(x - r)); i <= Math.min(width - 1, x + r); i++) {
        const t = 1 - ((i - x) ** 2 + (j - z) ** 2) / (r * r);
        if (t <= 0) continue;
        const index = at(i, j, level) + ch;
        bytes[index] = Math.max(bytes[index], Math.round(gain * t * t));
      }
    }
  }
  function room(a, b, c, level) {
    const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
    if (Math.abs(d) < 0.001) return;
    for (
      let j = Math.max(0, Math.floor(Math.min(a.z, b.z, c.z) * scale));
      j < Math.min(rows, Math.max(a.z, b.z, c.z) * scale);
      j++
    ) {
      for (
        let i = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x) * scale));
        i < Math.min(width, Math.max(a.x, b.x, c.x) * scale);
        i++
      ) {
        const x = (i + 0.5) / scale - c.x,
          z = (j + 0.5) / scale - c.z;
        const s = ((b.z - c.z) * x + (c.x - b.x) * z) / d,
          t = ((c.z - a.z) * x + (a.x - c.x) * z) / d;
        if (s >= 0 && t >= 0 && s + t <= 1) bytes[at(i, j, level) + 2] = 255;
      }
    }
  }
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    p = new Vector3(),
    matrix = new Matrix4();
  model.updateMatrixWorld(true);
  model.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const name = mesh.material?.name ?? '';
    const zone = name === 'hall_maple' ? 'hall' : name.includes('спортивное покрытие') ? 'gym' : null;
    if (zone) {
      if (!landmarks.has(zone)) landmarks.set(zone, new Box3());
      landmarks.get(zone).expandByObject(mesh);
    }
    const type = category(name);
    if (!type) return;
    const {
      index,
      attributes: {position},
    } = mesh.geometry;
    const read = (v, k) => v.fromBufferAttribute(position, index ? index.getX(k) : k).applyMatrix4(matrix);
    for (let n = 0; n < (mesh.isInstancedMesh ? mesh.count : 1); n++) {
      if (mesh.isInstancedMesh) {
        mesh.getMatrixAt(n, matrix);
        matrix.premultiply(mesh.matrixWorld);
      } else matrix.copy(mesh.matrixWorld);
      for (let i = 0; i < (index?.count ?? position.count); i += 3) {
        read(a, i);
        read(b, i + 1);
        read(c, i + 2);
        if (type === 'room') {
          room(a, b, c, storey(a.y));
          continue;
        }
        p.copy(a)
          .add(b)
          .add(c)
          .multiplyScalar(1 / 3);
        const level = storey(p.y - (type === 'panel' ? 0.5 : 0));
        const key = type + ':' + level + ':' + Math.round(p.x * 3) + ':' + Math.round(p.z * 3);
        if (type === 'pendant') {
          if (!bulbs.some((v) => v.distanceToSquared(p) < 0.0225)) bulbs.push(p.clone());
          continue;
        }
        if (visited.has(key)) continue;
        visited.add(key);
        if (type === 'panel') {
          const tall = p.z > 70 && (p.x < 35.6 || p.x > 117.4) && p.y < 7.4;
          const power = mesh.material.name.endsWith('off') ? 92 : 255;
          stamp(p, level, 0, tall ? 5.4 : 3.08, power);
          if (tall) stamp(p, 0, 0, 5.2, power);
          if (!anchors.some((q) => q.distanceToSquared(p) < 1.2)) anchors.push(p.clone());
        } else if (type === 'window') stamp(p, level, 1, 3.8, 218);
        else if (type === 'door') stamp(p, level, 0, 2.1, 170);
        else if (type === 'pot') stamp(p, level, 3, 0.45, 226);
        else if (type === 'locker') stamp(p, level, 3, 0.54, 176);
      }
    }
  });
  // Penumbra at partitions, to keep a desk crossing a doorway from popping.
  const copy = bytes.slice();
  for (let z = 1; z < rows * 3 - 1; z++)
    for (let x = 1; x < width - 1; x++) {
      if (z % rows === 0 || z % rows === rows - 1) continue;
      const i = 4 * (z * width + x) + 2;
      bytes[i] = (copy[i] * 4 + copy[i - 4] + copy[i + 4] + copy[i - 4 * width] + copy[i + 4 * width]) >> 3;
    }
  const texture = new DataTexture(bytes, width, rows * 3);
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return {
    texture,
    anchors,
    bulbs,
    sample(point) {
      if (point.x < 0 || point.x >= width / scale || point.z < 0 || point.z >= rows / scale)
        return {pool: 0, room: false};
      const i = at(Math.floor(point.x * scale), Math.floor(point.z * scale), storey(point.y));
      let venue;
      for (const [id, b] of landmarks) {
        if (
          point.x >= b.min.x &&
          point.x <= b.max.x &&
          point.z >= b.min.z &&
          point.z <= b.max.z &&
          point.y >= b.min.y &&
          point.y < b.max.y + 6.9
        )
          venue = id;
      }
      return {pool: bytes[i] / 255 || 0, room: bytes[i + 2] > 127, venue};
    },
  };
}

export function installEveningField(field) {
  sheet.value?.dispose();
  sheet.value = field.texture;
}

export function setEveningSources(lamp, loss, door, open) {
  if (lamp) disturbance.value.set(lamp.x, lamp.y, lamp.z, loss);
  else disturbance.value.w = 0;
  if (door) threshold.value.set(door.x, door.y, door.z, open);
  else threshold.value.w = 0;
}

const declarations = `
  uniform float eveningTime;
  uniform sampler2D eveningSheet;
  uniform vec4 eveningLoss;
  uniform vec4 eveningDoor;
  vec4 eveningAt(vec3 p) {
    float level = p.y < 3.35 ? 0. : (p.y < 7.50 ? 1. : 2.);
    vec2 uv = clamp(p.xz / vec2(140.,98.),vec2(.0015),vec2(.9985));
    return texture2D(eveningSheet, vec2(uv.x, (uv.y+level)/3.));
  }
`;

export function eveningReceiver(material) {
  if (
    !material.isMeshStandardMaterial ||
    material.transparent ||
    !material.name ||
    material.name === 'nis305_fixture_unlit'
  )
    return;
  const compile = material.onBeforeCompile,
    key = material.customProgramCacheKey;
  const lamp = corridorFixtureMaterial(material.name);
  const blind = category(material.name) === 'window';
  const pendant = /Тёплая нить|Стекло подвесок/.test(material.name);
  const floor = /^(room_|floor_|f3_lino|stair$|NiS • InfoCenter|hall_maple|V15 • спортивное)/.test(material.name);
  const role = lamp ? 'lamp' : blind ? 'blind' : pendant ? 'pendant' : floor ? 'floor' : 'solid';
  material.customProgramCacheKey = () => key.call(material) + '-eve-' + role;
  material.onBeforeCompile = (shader, r) => {
    compile.call(material, shader, r);
    Object.assign(shader.uniforms, {
      eveningTime: dusk,
      eveningSheet: sheet,
      eveningLoss: disturbance,
      eveningDoor: threshold,
    });
    shader.fragmentShader =
      declarations +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      {
        vec3 p = cameraPosition - (vec4(vViewPosition,0.)*viewMatrix).xyz;
        vec4 field = eveningAt(p);
        float lampLoss = eveningLoss.w * (1.-smoothstep(.65,2.65,length(p.xz-eveningLoss.xz)))
                       * (1.-smoothstep(2.95,3.42,abs(p.y-eveningLoss.y)));
        ${
          lamp
            ? `
          outgoingLight *= mix(vec3(1.10,1.09,1.02),vec3(.29,.36,.44),field.b*.92)*(1.-.95*lampLoss);
        `
            : pendant
              ? `outgoingLight *= vec3(2.25,1.65,1.15);`
              : `
          vec3 nw = inverseTransformDirection(normal, viewMatrix);
          // Group the fittings in service bays. Keep the interrupted rhythm
          // stable in world space as the player turns.
          float bay = smoothstep(-.78,.65,sin(p.z*.62 + p.x*.34));
          float pool = field.r * (1.-field.b*.87)*(.55+.53*bay);
          float door = eveningDoor.w * (1.-smoothstep(.45,3.15,distance(p,eveningDoor.xyz)));
          float up = max(0.,nw.y);
          float room = field.b;
          vec3 indirect = mix(vec3(.164,.209,.29),vec3(.079,.12,.196),room);
          vec3 white = mix(vec3(.99,1.04,1.025),vec3(1.21,1.01,.77),.5+.5*sin(.46*p.x+.32*p.z));
          vec3 wash = indirect + white * pool * (.56+.16*up)*(1.-.46*max(0.,-nw.y));
          wash += vec3(.028,.082,.163)*field.g;
          // Slits of light through the upper panes. Project along the same
          // oblique ray onto walls, desk tops and flooring. Fade at grazing angles.
          float sash = (p.x+p.z)*.707107 + p.y*.49;
          float widthSash = fwidth(sash);
          if (field.g>.01 && room>.01) {
            float aperture = 1.-smoothstep(.29,.43,abs(fract(sash*.47)-.5));
            float bars = smoothstep(.038,.082,abs(fract(sash*.94)-.5));
            float beam = field.g*room*aperture*bars*(1.-smoothstep(.18,.64,widthSash));
            wash += vec3(.26,.43,.61)*beam*(.14+up);
          }
          if (p.z>74.8 && p.x>117.45 && p.y<7.3) {
            // Closed auditorium. The stage work light falls short of the first rows.
            vec2 stage=(p.xz-vec2(120.7,83.85))*vec2(.33,.187);
            wash = wash*vec3(.55,.59,.69)+vec3(1.78,1.08,.48)*exp2(-dot(stage,stage)*1.65)*(.16+.84*up)+vec3(.037,.046,.057);
          }
          if (p.z>70. && p.x<35.55 && p.y<7.3) {
            wash *= vec3(.78,.93,1.06);
            wash += vec3(.067,.109,.146)*(1.-smoothstep(70.,83.,p.z));
          }
          if (p.y>7.46 && p.x<43.9 && p.z<44.1) {
            wash += room*vec3(.23,.255,.296);
          }
          wash += vec3(.92,.69,.41)*door;
          wash += room*(vec3(.032,.038,.042)+up*vec3(.027,.047,.068));
          wash += room*field.r*vec3(.095,.061,.039);
          wash += field.g*room*up*vec3(.09,.15,.22);
          vec2 atrium = p.xz-vec2(70.86,44.76);
          wash += vec3(1.13,.70,.30)*max(0.,1.-dot(atrium,atrium)*.009)*(1.-smoothstep(7.15,7.6,p.y));
          ${
            blind
              ? `// A small moving edge of transmission on selected slats.
          float u = p.x*.71+p.z*.69;
          float rib = abs(fract(u*8.4+.025*sin(eveningTime*.56+u))-.5);
          float weave = (1.-smoothstep(.005,.046,rib))*(1.-smoothstep(.015,.063,fwidth(u)));
          wash *= vec3(.63,.72,.81) * (.61+.39*smoothstep(3.6,6.45,p.y));
          wash += vec3(.19,.26,.32)*weave*field.g;`
              : ''
          }
          ${floor ? `wash *= 1.-.61*field.a;` : ''}
          outgoingLight *= wash * (1.-.74*lampLoss);
          // Traces of night sky pick out silhouettes even on dark furniture.
          outgoingLight += material.diffuseColor*vec3(.008,.013,.021)*room*(.35+up);
          // Preserve the task light added by the actual 305 wall switch.
          #ifdef EVENING_305
            outgoingLight += material.diffuseColor * vec3(.19,.166,.124) * power305 * room *
              step(7.64,p.y)*step(51.34,(p.x+p.z)*.7071)*step((p.x+p.z)*.7071,58.50)*
              step(abs(p.z-p.x)*.7071,3.86);
          #endif
        `
        }
      }
      #include <opaque_fragment>`
      );
  };
}

export function eveningTime(t) {
  dusk.value = t;
}
