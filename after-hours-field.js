import {Box3, DataTexture, LinearFilter, Matrix4, Vector3, Vector4} from 'three';
import {corridorFixtureMaterial} from './corridor-lights.js';
import {floorKind} from './school-floors.js';
import {horizonLight, openAir} from './evening-sky.js';

// One RGBA lookup per receiver. R = pools, G = window spill, B = empty
// classroom coverage, A = static contact. Rebuild from the loaded school,
// before doors are split and movable furniture is registered. No mesh IDs.
const width = 560,
  rows = 392,
  scale = 4;
// The plan of the open sky: the roof over a spot, the sky under it, the ground outside.
export const skySheet = {width, rows, scale, layers: 3};
const dusk = {value: 0};
const threshold = {value: new Vector4()};
export const disturbance = {value: new Vector4()};
// Characters and glass read the same sheet; 0 until a school is installed.
export const eveningSheet = {value: null}, eveningReady = {value: 0};
// Where the Hall Monitor puts the lamps out: x, z, storey + .5 ± shiver, strength.
export const huntShade = {value: new Vector4(0, 0, -1, 0)};
let current = null, everyLamp = false, roofs = null;
export const storey = (y) => (y < 3.35 ? 0 : y < 7.5 ? 1 : 2);
const at = (x, z, l) => 4 * ((l * rows + z) * width + x);

// Which lamps are out tonight. Decided once per fixture from its place in the
// school, so every player sees the same dark stretches and they never move.
// Long waves group dead lamps into bays; the hash breaks their regularity.
export function lampOut(p) {
  const x = Math.round(p.x), z = Math.round(p.z);
  const hash = Math.abs(Math.sin(x * 12.9898 + z * 78.233 + storey(p.y - 0.5) * 37.719) * 43758.5453) % 1;
  const bay = Math.sin(x * 0.31 + z * 0.23) + Math.sin(z * 0.47 - x * 0.19);
  return hash < (bay < -0.45 ? 0.72 : bay < 0.5 ? 0.24 : 0.06);
}
const category = (name) => {
  if (corridorFixtureMaterial(name)) return 'panel';
  if (/^room_(lab|class|it|service|admin|305_floor)/.test(name)) return 'room';
  if (
    /^(roller_blind|vertical_blind|blind_white|stair_blind|curtain_cream|blinds_pink|window_glass|blind$|blind_108)/.test(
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
  // Three storeys of the field, then three of R = this very lamp burns.
  const bytes = new Uint8Array(width * rows * 6 * 4);
  // Beside the lamps of the lowest storey lies the plan of the open sky: G = the roof
  // over the spot, B = how much sky gets in under it, A = how much the ground sees.
  // Closed everywhere until the map brings its own.
  for (let i = width * rows * 3; i < width * rows * 4; i++) bytes[i * 4 + 1] = 255;
  const anchors = [],
    bulbs = [],
    panels = [],
    doorways = [],
    visited = new Set();
  function stamp(p, level, ch, radius, gain, flat = false) {
    const x = p.x * scale - 0.5,
      z = p.z * scale - 0.5,
      r = radius * scale;
    for (let j = Math.max(0, Math.ceil(z - r)); j <= Math.min(rows - 1, z + r); j++) {
      for (let i = Math.max(0, Math.ceil(x - r)); i <= Math.min(width - 1, x + r); i++) {
        const t = 1 - ((i - x) ** 2 + (j - z) ** 2) / (r * r);
        if (t <= 0) continue;
        const index = at(i, j, level) + ch;
        bytes[index] = flat ? gain : Math.max(bytes[index], Math.round(gain * t * t));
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
          let fixture = panels.find((q) => q.at.distanceToSquared(p) < 1.2);
          // The hall and the gym keep every lamp: their only light is far above.
          if (!fixture) panels.push((fixture = {at: p.clone(), out: !tall && lampOut(p), tall, level, parts: []}));
          fixture.parts.push(p.clone());
        } else if (type === 'window') stamp(p, level, 1, 3.8, 218);
        else if (type === 'door') doorways.push({p: p.clone(), level});
        else if (type === 'pot') stamp(p, level, 3, 0.45, 226);
        else if (type === 'locker') stamp(p, level, 3, 0.54, 176);
      }
    }
  });
  for (const {at, out} of panels) if (!out) anchors.push(at);
  // Lamps add up softly, so no pool ends in an edge where two of them meet.
  // A dead one also takes the spill of its neighbours down with it.
  const pools = new Float32Array(width * rows * 3);
  function pool(p, level, radius, apply) {
    const x = p.x * scale - 0.5,
      z = p.z * scale - 0.5,
      r = radius * scale;
    for (let j = Math.max(0, Math.ceil(z - r)); j <= Math.min(rows - 1, z + r); j++) {
      for (let i = Math.max(0, Math.ceil(x - r)); i <= Math.min(width - 1, x + r); i++) {
        const t = 1 - ((i - x) ** 2 + (j - z) ** 2) / (r * r);
        if (t > 0) apply((level * rows + j) * width + i, t * t);
      }
    }
  }
  function lightPools(every) {
    pools.fill(0);
    const add = (gain) => (i, t) => (pools[i] += (1 - pools[i]) * t * gain);
    for (const {p, level} of doorways) pool(p, level, 2.1, add(0.45));
    for (const {at: p, out, tall, level} of panels) {
      if (out && !every) continue;
      pool(p, level, tall ? 5.4 : 3.3, add(tall ? 0.8 : 0.9));
      if (tall) pool(p, 0, 5.2, add(0.8));
    }
    if (!every) {
      for (const {at: p, out, level} of panels) if (out) pool(p, level, 2.9, (i, t) => (pools[i] *= 1 - 0.62 * t));
    }
    for (let i = 0; i < pools.length; i++) bytes[i * 4] = Math.round(pools[i] * 255);
    for (const {parts, out, level} of panels) {
      for (const p of parts) stamp(p, level + 3, 0, 0.9, out && !every ? 0 : 255, true);
    }
  }
  lightPools(false);
  // Penumbra at partitions, to keep a desk crossing a doorway from popping.
  const copy = bytes.slice();
  for (let z = 1; z < rows * 3 - 1; z++)
    for (let x = 1; x < width - 1; x++) {
      if (z % rows === 0 || z % rows === rows - 1) continue;
      const i = 4 * (z * width + x) + 2;
      bytes[i] = (copy[i] * 4 + copy[i - 4] + copy[i + 4] + copy[i - 4 * width] + copy[i + 4 * width]) >> 3;
    }
  const texture = new DataTexture(bytes, width, rows * 6);
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  let every = false;
  return {
    texture,
    anchors,
    lamps: panels.length,
    // School Chaos is not a night mode: it plays with every lamp on.
    allLamps(on) {
      if (on === every) return;
      lightPools((every = on));
      texture.needsUpdate = true;
    },
    bulbs,
    skyline(sheet) {
      const size = width * rows;
      for (let i = 0; i < size; i++) {
        bytes[(size * 3 + i) * 4 + 1] = sheet ? sheet[i] : 255;
        bytes[(size * 3 + i) * 4 + 2] = sheet ? sheet[size + i] : 0;
        bytes[(size * 3 + i) * 4 + 3] = sheet ? sheet[size * 2 + i] : 0;
      }
      texture.needsUpdate = true;
    },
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
  if (eveningSheet.value !== field.texture) eveningSheet.value?.dispose();
  eveningSheet.value = field.texture;
  eveningReady.value = 1;
  current = field;
  field.allLamps?.(everyLamp);
  field.skyline?.(roofs);
}

// The roofs of a map that lets people out; none for the older ones.
export function installSkyline(sheet) {
  roofs = sheet;
  openAir.value = sheet ? 1 : 0;
  current?.skyline?.(roofs);
}

export function lightEveryLamp(on) {
  everyLamp = on;
  current?.allLamps?.(on);
}

export function setEveningSources(lamp, loss, door, open) {
  if (lamp) disturbance.value.set(lamp.x, lamp.y, lamp.z, loss);
  else disturbance.value.w = 0;
  if (door) threshold.value.set(door.x, door.y, door.z, open);
  else threshold.value.w = 0;
}

// Whether the ceiling lamp at this spot burns tonight.
const eveningLookup = `
  uniform sampler2D eveningSheet;
  uniform float eveningReady;
  uniform vec4 huntShade;
  float huntLit(vec2 at, float level) {
    if (huntShade.w <= 0. || floor(huntShade.z) != level) return 1.;
    float reach = (fract(huntShade.z)-.5)*10.;
    return 1.-huntShade.w*(1.-smoothstep(4.2,8.4,distance(at,huntShade.xy)-reach));
  }
  float lampBurns(vec2 at, float level) {
    vec2 uv = clamp(at / vec2(140.,98.),vec2(.0015),vec2(.9985));
    return smoothstep(.25,.75,texture2D(eveningSheet, vec2(uv.x, (uv.y+level+3.)/6.)).r)*pow(huntLit(at,level),3.);
  }
  // Soft light under the lamps around this spot.
  float lampPool(vec2 at, float level) {
    vec2 uv = clamp(at / vec2(140.,98.),vec2(.0015),vec2(.9985));
    return smoothstep(.04,.62,texture2D(eveningSheet, vec2(uv.x, (uv.y+level)/6.)).r)*huntLit(at,level);
  }
`;
// Several passes wrap one material and each may need the lookup: keep a single
// copy, ahead of all of them.
export function addEveningLookup(shader) {
  Object.assign(shader.uniforms, {eveningSheet, eveningReady, huntShade});
  shader.fragmentShader = eveningLookup + shader.fragmentShader.replace(eveningLookup, '');
}
const declarations = `
  uniform float openAir;
  uniform float eveningTime;
  uniform vec4 eveningLoss;
  uniform vec4 eveningDoor;
  ${horizonLight}
  // Metres past the edges of the plan. The sheet knows nothing there, and its
  // last row would run on across the street as bands of light.
  float pastPlan(vec3 p) { return max(max(-p.x,-p.z), max(p.x-140.,p.z-98.)); }
  vec4 eveningAt(vec3 p) {
    float level = p.y < 3.35 ? 0. : (p.y < 7.50 ? 1. : 2.);
    vec2 uv = clamp(p.xz / vec2(140.,98.),vec2(.0015),vec2(.9985));
    vec4 field = texture2D(eveningSheet, vec2(uv.x, (uv.y+level)/6.)) * (1.-smoothstep(0.,3.,pastPlan(p)));
    field.r *= huntLit(p.xz, level);
    return field;
  }
  // How much of the evening sky a spot sees: all of it above the roofs, what is
  // left of it under a canopy, none in a room.
  vec4 skyPlan(vec3 p) {
    // Past the edges of the plan there is only the street.
    if (pastPlan(p) > 2.) return vec4(0.,1.-openAir,openAir,openAir);
    vec2 uv = clamp(p.xz / vec2(140.,98.),vec2(.0015),vec2(.9985));
    return texture2D(eveningSheet, vec2(uv.x, (uv.y+3.)/6.));
  }
  float eveningSky(vec3 p) {
    vec4 over = skyPlan(p);
    return max(smoothstep(-.35,.25,p.y-over.g*25.5), over.b*step(p.y,3.35));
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
  const floor = /^(room_|floor_|f3_lino|stair$|stair_108|NiS • InfoCenter|hall_maple|V15 • спортивное)/.test(floorKind(material.name));
  const ground = /^(paving_|lawn_|soil_nis|courtyard$|V73 • Бетон крыльца|V74 • (Матовый асфальт|Осенняя почва))/.test(material.name);
  const role = lamp ? 'lamp' : blind ? 'blind' : pendant ? 'pendant' : floor ? 'floor' : ground ? 'ground' : 'solid';
  material.customProgramCacheKey = () => key.call(material) + '-eve-' + role;
  material.onBeforeCompile = (shader, r) => {
    compile.call(material, shader, r);
    Object.assign(shader.uniforms, {
      openAir,
      eveningTime: dusk,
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
          vec3 lit = mix(vec3(1.16,1.10,.90),vec3(.62,.56,.42),field.b*.92)*(1.-.95*lampLoss);
          outgoingLight *= mix(vec3(.034,.030,.022),lit,lampBurns(p.xz,p.y-.5 < 3.35 ? 0. : p.y-.5 < 7.5 ? 1. : 2.));
        `
            : pendant
              ? `outgoingLight *= vec3(2.25,1.65,1.15);`
              : `
          vec3 nw = inverseTransformDirection(normal, viewMatrix);
          float up = max(0.,nw.y);
          // Out of doors the last blue of the evening is left. Asked an arm's
          // length away, past the overhang of the roof.
          float sky = ${ground ? 'skyPlan(p).a' : 'eveningSky(p + nw*1.1)'};
          // The lamps of the rooms do not light the roof above them.
          field.rgb *= 1.-step(3.35,p.y)*sky*up;
          // Group the fittings in service bays. Keep the interrupted rhythm
          // stable in world space as the player turns.
          float bay = smoothstep(-.78,.65,sin(p.z*.62 + p.x*.34));
          float pool = field.r * (1.-field.b*.87)*(.55+.53*bay);
          float door = eveningDoor.w * (1.-smoothstep(.45,3.15,distance(p,eveningDoor.xyz)));
          float room = field.b;
          vec3 indirect = mix(vec3(.186,.166,.124),vec3(.118,.104,.078),room) * mix(.88,1.,smoothstep(.04,.62,field.r));
          vec3 white = mix(vec3(1.17,1.09,.84),vec3(1.28,1.06,.72),.5+.5*sin(.46*p.x+.32*p.z));
          vec3 wash = indirect + white * pool * (.56+.16*up)*(1.-.46*max(0.,-nw.y));
          wash += vec3(.082,.076,.062)*field.g;
          // Slits of light through the upper panes. Project along the same
          // oblique ray onto walls, desk tops and flooring. Fade at grazing angles.
          float sash = (p.x+p.z)*.707107 + p.y*.49;
          float widthSash = fwidth(sash);
          if (field.g>.01 && room>.01) {
            float aperture = 1.-smoothstep(.29,.43,abs(fract(sash*.47)-.5));
            float bars = smoothstep(.038,.082,abs(fract(sash*.94)-.5));
            float beam = field.g*room*aperture*bars*(1.-smoothstep(.18,.64,widthSash));
            wash += vec3(.50,.43,.30)*beam*(.14+up);
          }
          if (sky<.5 && p.z>74.8 && p.x>117.45 && p.y<7.3) {
            // Closed auditorium. The stage work light falls short of the first rows.
            vec2 stage=(p.xz-vec2(120.7,83.85))*vec2(.33,.187);
            wash = wash*vec3(.66,.61,.52)+vec3(1.78,1.08,.48)*exp2(-dot(stage,stage)*1.65)*(.16+.84*up)+vec3(.050,.046,.038);
          }
          if (sky<.5 && p.z>70. && p.x<35.55 && p.y<7.3) {
            wash *= vec3(1.0,.95,.80);
            wash += vec3(.122,.110,.082)*(1.-smoothstep(70.,83.,p.z));
          }
          if (p.y>7.46 && p.x<43.9 && p.z<44.1) {
            wash += room*vec3(.290,.262,.205);
          }
          wash += vec3(.92,.69,.41)*door;
          wash += room*(vec3(.042,.038,.030)+up*vec3(.052,.047,.036));
          wash += room*field.r*vec3(.095,.061,.039);
          wash += field.g*room*up*vec3(.165,.145,.108);
          vec2 atrium = p.xz-vec2(70.86,44.76);
          wash += vec3(1.13,.70,.30)*max(0.,1.-dot(atrium,atrium)*.009)*(1.-smoothstep(7.15,7.6,p.y));
          ${
            blind
              ? `// A small moving edge of transmission on selected slats.
          float u = p.x*.71+p.z*.69;
          float rib = abs(fract(u*8.4+.025*sin(eveningTime*.56+u))-.5);
          float weave = (1.-smoothstep(.005,.046,rib))*(1.-smoothstep(.015,.063,fwidth(u)));
          wash *= vec3(.80,.73,.60) * (.61+.39*smoothstep(3.6,6.45,p.y));
          wash += vec3(.30,.26,.19)*weave*field.g;`
              : ''
          }
          ${floor ? `wash *= 1.-.61*field.a;` : ''}
          // What bounces off the walls goes with the lamps.
          wash *= .36+.64*huntLit(p.xz, p.y < 3.35 ? 0. : (p.y < 7.50 ? 1. : 2.));
          outgoingLight *= wash * (1.-.74*lampLoss);
          if (sky > 0.) {
            outgoingLight += material.diffuseColor*mix(vec3(.040,.045,.056),vec3(.105,.130,.178),.5+.5*nw.y)*sky;
            // Panes glow from inside.
            outgoingLight += totalEmissiveRadiance*(1.-min(wash,vec3(1.)))*sky;
            // Evening air. Nothing of it shows across the yard; houses down the street
            // are shapes against the sky, and the end of the ground is lost in it.
            vec3 ray = p-cameraPosition;
            float haze = dot(ray,ray);
            vec3 air = (horizon+afterglow(ray)) * mix(.62,1.,smoothstep(102400.,490000.,haze));
            outgoingLight = mix(outgoingLight, air, (1.-exp2(-haze/48400.))*sky);
          }
          // Traces of night sky pick out silhouettes even on dark furniture.
          outgoingLight += material.diffuseColor*vec3(.015,.013,.010)*room*(.35+up);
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
    addEveningLookup(shader);
  };
}

export function eveningTime(t) {
  dusk.value = t;
}
