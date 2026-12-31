import {eveningReceiver} from './after-hours-field.js';
import {lightSchoolMaterial, rc07Lighting} from './school-field.js';
import {createEveningSky} from './evening-sky.js';
import {lightStairLanding} from './stair-daylight.js';
import * as T from 'three';
import { reflectCeilingPanels } from './night-output.js';
import {corridorFixtureMaterial, corridorShade} from './corridor-lights.js';
import {floorKind} from './school-floors.js';
import {addClassroomEvening} from './classroom-evening.js';

// Look constants. They pair with tools/night_bake.py: a rebaked map needs no code change,
// only a retune of these numbers if its brightness shifts.
const bakedExposure = { value: rc07Lighting ? .133 : .114 };
if (typeof window !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.nisBakedExposure = bakedExposure;  // review hook
const look = {
  warmth: .42,         // how much of the baked light keeps its colour (0 = neutral grey light)
  floorRolloff: .34,   // compresses hotspots in the baked floor radiance
  poolWalls: 3.5,      // extra light on walls and ceilings under a fixture
  poolNear: 3,         // atlas mip bias of the tight pool (3 = ~1.5 m box)
  poolWide: 5,         // atlas mip bias of the wide pool (5 = ~6 m box)
  cornerDark: .5,      // brightness left at the very bottom of a wall
  cornerHeight: .4,    // metres over which that darkening fades out
  floorSoften: 1.2,    // metres: blur radius of the bake on upward faces outside the floor list
};
// Floor reflections of the ceiling panels (night-output.js reflectCeilingPanels).
const floorReflection = {
  stone: 1, corridor: .87, rooms: .45,  // gloss per floor finish
  strength: rc07Lighting ? 1.7 : 1.2, // overall level before Fresnel
  peak: rc07Lighting ? .155 : .17, // compress the streak without clipping the floor
  cone: rc07Lighting ? .16 : .18, // blur growth per metre of ray, times roughness
  reach: 22,           // metres of ray after which reflections fade out
};
const floorLevels = { f1: 0, f2: 3.55 };

export function lightInterior(renderer, scene) {
  renderer.toneMapping = T.AgXToneMapping;
  renderer.toneMappingExposure = 1.14;
  scene.background = new T.Color(0x14191d);
  if (rc07Lighting) scene.add(createEveningSky());
  // Use soft neutral bounce, not camera-distance darkening or a new light pass.
  scene.add(new T.HemisphereLight(0xe4ded4, 0x8b7b6c, .22));
}

function shadeFloor(material, bake, gain) {
  const albedo = bake.albedo[material.name];
  const grout = !albedo && /^(floor_f1|granite)$/.test(material.name);
  const physics = rc07Lighting && material.name === 'room_lab';
  // The key names what changes the text below, not whose floor it is: two dozen
  // floors share one program instead of making the driver build it for each.
  material.customProgramCacheKey = () => 'floor-bake' + (albedo ? '-picture' : '') + (grout ? '-grout' : '') + (physics ? '-physics' : '');
  material.onBeforeCompile = shader => {
    shader.uniforms.floorLight1 = {value: bake.light1};
    shader.uniforms.floorLight2 = {value: bake.light2};
    shader.uniforms.floorLight3 = {value: bake.light3};
    shader.uniforms.irradianceMax = {value: bake.max};
    shader.uniforms.bakeGain = gain;
    if (albedo) {
      shader.uniforms.albedoMap = {value: albedo.map};
      shader.uniforms.albedoTile = {value: albedo.tile};
    }
    shader.vertexShader = 'varying vec3 surfaceWorld;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
      vec4 surfacePosition = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        surfacePosition = instanceMatrix * surfacePosition;
      #endif
      surfaceWorld = (modelMatrix * surfacePosition).xyz;
      #include <project_vertex>`);
    shader.fragmentShader = 'varying vec3 surfaceWorld;\nuniform sampler2D floorLight1;uniform sampler2D floorLight2;uniform sampler2D floorLight3;uniform float irradianceMax;uniform float bakeGain;\n'
      + (albedo ? 'uniform sampler2D albedoMap;uniform float albedoTile;\n' : '') + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      ${albedo ? 'diffuseColor.rgb = texture2D(albedoMap, surfaceWorld.xz / albedoTile).rgb;' : ''}
      ${grout ? `
        vec2 grid = surfaceWorld.xz / 0.60;
        vec2 grad = max(fwidth(grid), vec2(0.0001));
        vec2 edge = 0.5 - abs(fract(grid) - 0.5);
        vec2 groove = 1.0 - smoothstep(vec2(0.), grad + 0.004, edge);
        float seam = max(groove.x, groove.y) * (1.0-smoothstep(0.04,0.28,max(grad.x,grad.y)));
        diffuseColor.rgb *= 1.0 - seam * 0.22;
      ` : ''}`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      vec2 bakeUv = (surfaceWorld.xz - vec2(4.,0.)) / vec2(128.,96.);
      vec4 bakedFloor = surfaceWorld.y < 2.1 ? texture2D(floorLight1, bakeUv) : surfaceWorld.y < 7.3 ? texture2D(floorLight2, bakeUv) : texture2D(floorLight3, bakeUv);
      if (all(greaterThan(bakeUv, vec2(0.))) && all(lessThan(bakeUv, vec2(1.)))) {
        vec3 radiance = bakedFloor.rgb * bakedFloor.rgb * irradianceMax;
        // Lift the toe of the bake while compressing isolated hotspots near fixtures.
        radiance = radiance / (1. + radiance * ${look.floorRolloff.toFixed(2)});
        ${physics ? 'radiance *= 1. - .24 * eveningPhysicsRoom(surfaceWorld);' : ''}
        vec3 nightFloor = diffuseColor.rgb * (vec3(.036, .034, .031) + radiance * bakeGain);
        float coverage = smoothstep(.25, .88, bakedFloor.a);
        reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, nightFloor, coverage);
      }`);
    corridorShade(shader, 'surfaceWorld');
    if (physics) addClassroomEvening(shader);
  };
}

// Walls, ceilings and furniture take their ambient light from the same Cycles bake: the
// radiance from the floor below the surface, scaled by which way the surface faces.
// The third bake covers only part of the upper level. Keep some real-time fill: a
// floor shadow or missing projection coverage does not make the wall above it black.
function bakedAmbient(material, bake, gain) {
  const previous = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey;
  material.customProgramCacheKey = () => previousKey.call(material) + '-baked-ambient';
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.uniforms.ambientLight1 = {value: bake.light1};
    shader.uniforms.ambientLight2 = {value: bake.light2};
    shader.uniforms.ambientLight3 = {value: bake.light3};
    shader.uniforms.ambientMax = {value: bake.max};
    shader.uniforms.ambientGain = gain;
    shader.uniforms.ambientPanels = {value: bake.panelPool};
    shader.vertexShader = 'varying vec3 bakeWorld;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      vec4 bakePosition = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        bakePosition = instanceMatrix * bakePosition;
      #endif
      bakeWorld = (modelMatrix * bakePosition).xyz;
      #include <project_vertex>`);
    shader.fragmentShader = `varying vec3 bakeWorld;
      uniform sampler2D ambientLight1;uniform sampler2D ambientLight2;uniform sampler2D ambientLight3;uniform float ambientMax;uniform float ambientGain;uniform sampler2D ambientPanels;
      // Use the same receiver as the centre sample for all taps. Blending in a
      // different storey brings its fixture pools into the room above it.
      vec3 softFloorEnergy(sampler2D receiver, vec2 uv, vec2 stride) {
        vec4 a = texture2D(receiver, uv + vec2(stride.x, 0.));
        vec4 b = texture2D(receiver, uv - vec2(stride.x, 0.));
        vec4 c = texture2D(receiver, uv + vec2(0., stride.y));
        vec4 d = texture2D(receiver, uv - vec2(0., stride.y));
        return (a.rgb*a.rgb*a.a + b.rgb*b.rgb*b.a + c.rgb*c.rgb*c.a + d.rgb*d.rgb*d.a)
             / max(a.a + b.a + c.a + d.a, .001);
      }
      // Softened fixture footprint of the ceiling above this floor, blurred over a few metres.
      float fixturePool(vec2 xz, vec2 tile) {
        vec2 uv = (xz - vec2(4., 0.)) / vec2(128., 96.);
        vec2 inside = step(vec2(0.), uv) * step(uv, vec2(1.));
        vec2 at = (clamp(uv, .002, .998) + tile) / vec2(3., 2.);
        // In RC07, use fixed physical footprints (~0.8 m and ~6.4 m) rather
        // than a mip bias which would move the light as the camera moves.
        float near = ${rc07Lighting ? 'textureLod' : 'texture2D'}(ambientPanels, at, ${rc07Lighting ? '2.0' : look.poolNear.toFixed(1)}).g;
        ${rc07Lighting ? 'return near * inside.x * inside.y;' : `
        float wide = texture2D(ambientPanels, at, ${look.poolWide.toFixed(1)}).g;
        return (near + wide * 4.) * inside.x * inside.y;
        `}
      }
      `
      + shader.fragmentShader.replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      {
        vec3 worldNormal = inverseTransformDirection(normal, viewMatrix);
        // Sample just in front of a vertical face so its footprint does not fall
        // behind a cabinet or wall, outside the floor receiver.
        vec2 uv = (bakeWorld.xz + worldNormal.xz * .24 - vec2(4.,0.)) / vec2(128.,96.);
        vec4 area = vec4(0.);
        bool upperReceiver = false;
        if (all(greaterThan(uv, vec2(0.))) && all(lessThan(uv, vec2(1.)))) {
          area = bakeWorld.y < 3.3 ? texture2D(ambientLight1, uv) : texture2D(ambientLight2, uv);
          if (bakeWorld.y >= 7.4) {
            // Tall rooms use the second floor where there is no third-floor receiver.
            vec4 upper = texture2D(ambientLight3, uv);
            upperReceiver = upper.a > .25;
            if (upperReceiver) area = upper;
          }
        }
        vec3 energy = area.rgb * area.rgb * ambientMax;
        // Upward faces (unlisted floors, gallery walkways, desks) see the bake head-on:
        // average it over about a metre so lamp pools read as soft light, not as spots.
        if (worldNormal.y > .5 && area.a > .25) {
          vec2 stride = vec2(${(look.floorSoften / 128).toFixed(4)}, ${(look.floorSoften / 96).toFixed(4)});
          vec3 around = upperReceiver ? softFloorEnergy(ambientLight3, uv, stride)
            : bakeWorld.y < 3.3 ? softFloorEnergy(ambientLight1, uv, stride)
            : softFloorEnergy(ambientLight2, uv, stride);
          energy = mix(energy, around * ambientMax, .6);
        }
        float luminance = dot(energy, vec3(.2126,.7152,.0722));
        vec3 warmBounce = mix(vec3(luminance), energy, ${look.warmth.toFixed(2)});
        vec3 bounce = warmBounce / (1. + .28 * luminance) * ambientGain;
        float facing = .66 + .22 * worldNormal.y;
        float coverage = smoothstep(.15, .88, area.a);
        // Light pools: brighter near the ceiling under a fixture, fading toward the floor and
        // between fixtures. Joints between wall and floor stay dark.
        float level = bakeWorld.y < 3.3 ? ${floorLevels.f1.toFixed(2)} : ${floorLevels.f2.toFixed(2)};
        ${rc07Lighting ? `
        // Use the receiver alpha to distinguish an upper floor from a
        // double-height room. Two panel families share the middle storey.
        if (upperReceiver) level = 7.65;
        float height = bakeWorld.y - level;
        vec2 tile = bakeWorld.y < 3.3 ? vec2(0.,0.) :
          bakeWorld.y < 7.4 ? vec2(1.,0.) : upperReceiver ? vec2(2.,1.) : vec2(1.,1.);
        vec2 sampleXZ = bakeWorld.xz + worldNormal.xz * .30;
        float evening = eveningPhysicsRoom(bakeWorld);
        bounce *= 1. - .18 * evening;
        float pool = fixturePool(sampleXZ,tile) * (1. - .60 * evening);
        float reach = worldNormal.y < -.5 ? 1.15 : smoothstep(.9,2.8,height);
        float corner = mix(.76,1.,smoothstep(0.,.34,height));
        vec3 ambient = (vec3(.050,.049,.047) + bounce*facing*coverage) * corner;
        // A ceiling footprint by itself cannot illuminate empty receiver
        // space behind a wall. Keep the unbaked fallback out of the pool.
        ambient += bounce * facing * coverage * min(pool*reach*2.8,.75);
        ` : `
        float height = bakeWorld.y - level;
        vec2 tile = bakeWorld.y < 3.3 ? vec2(0., 0.) : bakeWorld.y < 7.4 ? vec2(1., 0.) : vec2(1., 1.);
        float pool = fixturePool(bakeWorld.xz + worldNormal.xz * .3, tile);
        float reach = worldNormal.y < -.5 ? 1. : smoothstep(.9, 2.8, height);
        float corner = bakeWorld.y < 7.4 ? mix(${look.cornerDark.toFixed(2)}, 1., smoothstep(0., ${look.cornerHeight.toFixed(2)}, height)) : 1.;
        vec3 ambient = (vec3(.036, .034, .030) + bounce * facing * coverage) * corner;
        ambient *= 1. + pool * reach * ${look.poolWalls.toFixed(2)};
        `}
        reflectedLight.indirectDiffuse = max(reflectedLight.indirectDiffuse, material.diffuseColor * ambient);
        // Metal has little or no diffuse contribution. Return dark reflected room light
        // using the same local bake, with a small neutral minimum for unbaked surfaces.
        vec3 reflectedRoom = vec3(.059, .056, .052) + bounce * coverage * .67;
        // A feathered reflection of the ceiling on polished hardware.
        float faceReflection = .64 + .36 * max(worldNormal.y, 0.);
        if (metalnessFactor > .01) {
          vec3 reflected = reflect(normalize(bakeWorld-cameraPosition),worldNormal);
          float polish = (1. - roughnessFactor) * metalnessFactor;
          float seam = reflected.y - .42;
          faceReflection = .48 + .7 * max(reflected.y, 0.)
            + polish * (2.6 + 3. * pool) * exp2(-seam*seam*48.);
        }
        reflectedLight.indirectSpecular += material.specularColor * reflectedRoom * faceReflection;
      }`);
    corridorShade(shader, 'bakeWorld');
    if (rc07Lighting) addClassroomEvening(shader);
  };
}

// The atrium hangs over a void. Flooring coverage would project the outline
// of the mezzanine onto this ceiling, so use the soft bounce from its chandelier.
function shadeAtriumCanopy(material) {
  material.customProgramCacheKey = () => 'atrium-canopy-bounce';
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 canopyWorld;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      vec4 canopyPosition = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        canopyPosition = instanceMatrix * canopyPosition;
      #endif
      canopyWorld = (modelMatrix * canopyPosition).xyz;
      #include <project_vertex>`);
    shader.fragmentShader = 'varying vec3 canopyWorld;\n' + shader.fragmentShader.replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      vec3 toChandelier = canopyWorld - vec3(70.86, 5.2, 44.76);
      float bounce = 1. / (1. + dot(toChandelier, toChandelier) * .034);
      vec3 ceilingLight = vec3(.126, .116, .105) + bounce * vec3(.28, .245, .20);
      reflectedLight.indirectDiffuse += material.diffuseColor * ceilingLight${rc07Lighting ? ' * .88' : ''};`);
  };
}

// The main export has no stair albedo. Reuse the mineral map for the
// columns, landing and risers, but never replace an authored stone finish.
// Both bake hooks supply world position, even for instanced surfaces.
function stoneGrain(material, stone, position) {
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey;
  const stair = material.name === 'stair';
  material.customProgramCacheKey = () => key.call(material) + '-grain-' + position;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.uniforms.stoneGrain = {value: stone};
    shader.fragmentShader = 'uniform sampler2D stoneGrain;\n' + shader.fragmentShader.replace('#include <normal_fragment_maps>', `
      {
        vec3 p = ${position};
        vec3 n = inverseTransformDirection(normal,viewMatrix);
        vec2 uv = abs(n.y) > .7 ? p.xz : vec2(p.x*n.z - p.z*n.x,p.y);
        float mineral = texture2D(stoneGrain,uv * 1.85).r - .5;
        diffuseColor.rgb *= 1. + ${stair ? '1.3' : '.58'}*mineral;
      }
      #include <normal_fragment_maps>`);
  };
}

// Ceiling tiles (60 cm grid) drawn in the shader: the scene builds them procedurally,
// which glTF cannot export, so the material arrives as a flat colour.
function gridCeiling(material) {
  const diagonal = material.name === 'ceiling_diag';
  material.customProgramCacheKey = () => 'ceiling-grid' + (diagonal ? '-diagonal' : '');
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 surfaceWorld;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
      surfaceWorld = (modelMatrix * vec4(transformed, 1.)).xyz;
      #include <project_vertex>`);
    shader.fragmentShader = 'varying vec3 surfaceWorld;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec2 grid = ${diagonal ? 'mat2(.707107,.707107,-.707107,.707107) *' : ''} surfaceWorld.xz / 0.60;
      vec2 grad = max(fwidth(grid), vec2(0.0001));
      vec2 edge = 0.5 - abs(fract(grid) - 0.5);
      vec2 line = 1.0 - smoothstep(vec2(0.), grad + 0.012, edge);
      float seam = max(line.x, line.y) * (1.0 - smoothstep(0.05, 0.3, max(grad.x, grad.y)));
      diffuseColor.rgb *= 1.0 - seam * 0.3;`);
  };
}

// `folder` holds the light baked for one map; the floor pictures are shared by all.
export async function loadSurfaceTextures(renderer, lighting, folder = '') {
  const loader = new T.TextureLoader();
  const bakedImage = file => lighting ? lighting.texture(file,loader) : loader.loadAsync(file);
  const lights = Promise.all(['floor-light-f1.png', 'floor-light-f2.png', 'floor-light-f3.png'].map(async file => {
    const map = await bakedImage(folder + file);
    map.flipY = false;
    map.colorSpace = T.NoColorSpace;
    map.premultiplyAlpha = false;
    map.generateMipmaps = false;
    map.minFilter = T.LinearFilter;
    map.needsUpdate = true;
    return map;
  }));
  const metadata = lighting ? lighting.metadata(folder + 'floor-irradiance.json')
    : new T.FileLoader().setResponseType('json').loadAsync(folder + 'floor-irradiance.json');
  const tiles = metadata.then(meta => Promise.all(Object.entries(meta.albedo).map(async ([name, tile]) => {
    const map = await (lighting?.albedo?.(name) ?? loader.loadAsync(`albedo-${name}.jpg`));
    map.colorSpace = T.SRGBColorSpace;
    map.wrapS = map.wrapT = T.MirroredRepeatWrapping;
    map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    map.needsUpdate = true;
    return [name, {map, tile}];
  })));
  const panels = bakedImage(folder + 'night-panels.png');
  const [[light1, light2, light3], meta, entries, panelAtlas] = await Promise.all([lights, metadata, tiles, panels]);
  panelAtlas.flipY = false;
  panelAtlas.colorSpace = T.NoColorSpace;
  panelAtlas.minFilter = T.LinearFilter;
  panelAtlas.generateMipmaps = false;
  panelAtlas.needsUpdate = true;
  // A mipmapped copy for the soft light pools; the sharp original stays for reflections.
  const panelPool = panelAtlas.clone();
  panelPool.minFilter = T.LinearMipmapLinearFilter;
  panelPool.generateMipmaps = true;
  panelPool.needsUpdate = true;
  return {light1, light2, light3, max: meta.max, panelAtlas, panelPool, albedo: Object.fromEntries(entries)};
}

function shadeCorridorFixture(material) {
  const classroomFixture = rc07Lighting && material.name === 'fluor_tube';
  // These materials otherwise share the same Three program defines. The
  // extra classroom code must not reuse the first corridor lamp's program.
  material.customProgramCacheKey = () => classroomFixture ? 'corridor-fixture-classroom-v1' : 'corridor-fixture';
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 fixtureWorld;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      vec4 fixturePosition = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        fixturePosition = instanceMatrix * fixturePosition;
      #endif
      fixtureWorld = (modelMatrix * fixturePosition).xyz;
      #include <project_vertex>`);
    shader.fragmentShader = 'varying vec3 fixtureWorld;\n' + shader.fragmentShader;
    corridorShade(shader, 'fixtureWorld', true);
    if (classroomFixture) {
      addClassroomEvening(shader);
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        if (fixtureWorld.y > 6.74 && fixtureWorld.y < 6.85)
          totalEmissiveRadiance *= 1. - .94 * eveningPhysicsFootprint(fixtureWorld.xz);
      `);
    }
  };
}

export function finishSurfaces(model, renderer, bake) {
  const gain = bakedExposure;
  // Mineral grain for the granite columns, kept subtle like the render.
  const size = 128, pixels = new Uint8Array(size * size);
  let seed = 7321;
  for (let i = 0; i < pixels.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const n = seed / 4294967296;
    pixels[i] = n < .13 ? 22 : n > .88 ? 237 : 92 + 78*n;
  }
  const stone = new T.DataTexture(pixels, size, size, T.RedFormat);
  stone.wrapS = stone.wrapT = T.RepeatWrapping;
  stone.magFilter = T.LinearFilter;
  stone.minFilter = T.LinearMipmapLinearFilter;
  stone.generateMipmaps = true;
  stone.needsUpdate = true;
  const materials = new Set();
  model.traverse(object => {
    if (!object.isMesh) return;
    const surfaces = Array.isArray(object.material) ? object.material : [object.material];
    for (const surface of surfaces) materials.add(surface);
  });
  const hasStairLanding = [...materials].some(m => m.name === 'V74 • Стенки лестницы по фото');
  const tactileReference = rc07Lighting && [...materials].find(m => m.name === 'tactile_yellow' &&
    m.color?.r > m.color.g && m.color.g > m.color.b);
  for (const material of materials) {
    if (material.transparent && material.side === T.DoubleSide) material.forceSinglePass = true;
    if (material.map) material.map.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    const lino = rc07Lighting && material.name === 'f3_lino_light';
    const kind = floorKind(material.name);
    const floor = lino || /^(floor_|room_|courtyard$|stair$)/.test(kind);
    if (floor) shadeFloor(material, bake, gain);
    // Gloss as in the .blend (coat 0.12-0.2 on a rough base), not a mirror: no fake reflections.
    if (kind === 'floor_f2') {
      material.roughness = .42;
      material.clearcoat = .12;
      material.clearcoatRoughness = .08;
    }
    if (/^room_/.test(material.name)) {
      material.roughness = .5;
      material.clearcoat = .08;
      material.clearcoatRoughness = .1;
    }
    if (material.name === 'granite') material.roughness = .45;
    // The gallery strip has a white placeholder but no texture. Match the
    // existing tactile finish from the same map instead of treating the real
    // strip as a lighting artefact. Keep its authored geometry and collision.
    if (tactileReference && material.name === 'tactile_yellow2' && !material.map &&
        Math.min(material.color?.r, material.color?.g, material.color?.b) >= .99) {
      material.color.copy(tactileReference.color).lerp(new T.Color(.47, .41, .29), .37);
      material.roughness = Math.max(.68, material.roughness);
    }
    if (material.name === 'stair') material.roughness = .53;
    if (/^locker_(door|steel)/.test(material.name)) {
      material.roughness = .39;
      material.metalness = .18; // powder coat over steel
    }
    if (material.name === 'drop_glass') {
      material.opacity = .53;
      material.emissiveIntensity = .34;
      material.depthWrite = false;
    }
    if (material.name === 'drop_light') material.emissiveIntensity = 3.6;
    // Keep the atrium canopy matte. A near-black cavity behind the bronze slats
    // produced a high-contrast dotted pattern as the gaps narrowed in perspective.
    const atriumCanopy = material.name === 'grid_bronze' || material.name === 'plenum';
    if (atriumCanopy) {
      const slats = material.name === 'grid_bronze';
      material.color.setRGB(...(slats ? [.15, .112, .080] : [.132, .100, .074]));
      material.metalness = 0;
      material.roughness = .78;
      material.emissiveIntensity = 0;
      shadeAtriumCanopy(material);
    }
    if (material.name === 'ceiling' || material.name === 'ceiling_diag') gridCeiling(material);
    // Thin details that sit millimetres off a wall, floor or ceiling: pull them forward in depth
    // so they never fight with the surface behind them (flicker at a distance).
    if (/^(листы 108|tactile|portrait|frame_gold|values_panel|ornament|led_panel|led_off|kz_led_panel_600_|led_rim|fluor_tube|drop_light|ic_sign|sign_|tv_screen|laptop_screen|interactive_panel|chalkboard|blind|roller_blind|vertical_blind|stair_strip|skirting|locker_door|locker_inside|cabinet_oak|door_oak|radiator_white|cooler_white)/.test(material.name)) {
      material.polygonOffset = true;
      material.polygonOffsetFactor = -1;
      material.polygonOffsetUnits = -4;
    }
    if (/^(steel|steel_legs|stainless|aluminium|window_frame)$/.test(material.name)) {
      material.metalness = Math.min(material.metalness, 0.72);
      material.roughness = 0.30;
    }
    const originalGlass = /^(rail_glass|door_glass|glass)$/.test(material.name);
    const pane = originalGlass || (rc07Lighting && material.transparent &&
      /^(window_glass|door_glass_insert|V77 · Стекло галереи)$/.test(material.name));
    if (pane) {
      if (originalGlass) material.roughness = 0.15;
      if (material.name === 'glass') {
        material.color.setRGB(.19, .179, .164);
        material.opacity = Math.max(material.opacity, .23);
      }
      reflectCeilingPanels(material, bake.panelAtlas, true);
    }
    // Broad fabric highlights and tighter varnish reflections.
    if (/^(hall_fabric|curtain_cream|bag_navy|bag_black)$/.test(material.name)) material.roughness = 0.94;
    if (/^leather_/.test(material.name)) material.roughness = 0.56;
    if (/^(hall_maple|desk_laminate|cabinet_oak|door_oak|chair_beech)(?:\.\d+)?$|^door_108 · /.test(material.name)) material.roughness = 0.43;
    // Foliage and lacquered surfaces: matte under neutral bounce.
    if (/^(leaf_|plant_)/.test(material.name)) material.roughness = .78;
    // Light sources and screens keep their own look; backlit blinds are lit like walls.
    const lamp = corridorFixtureMaterial(material.name) || /^(led_|drop_|fluor_tube|tv_screen|laptop_screen|ic_sign|values_panel)/.test(material.name);
    if (!atriumCanopy && !floor && !lamp && !pane && !material.transparent && material.isMeshStandardMaterial) bakedAmbient(material, bake, gain);
    // Glossy streaks of the ceiling panels; stairs and other matte floors do not reflect.
    const gloss = kind === 'floor_f1' ? floorReflection.stone : kind === 'floor_f2' ? floorReflection.corridor :
      lino ? .66 : /^room_/.test(material.name) ? floorReflection.rooms : 0;
    if (gloss) reflectCeilingPanels(material, bake.panelAtlas, false, {...floorReflection, pool: bake.panelPool, gloss});
    if (material.emissive) {
      if (corridorFixtureMaterial(material.name)) {
        shadeCorridorFixture(material);
        material.emissive.set(rc07Lighting ? 0xfffcf7 : 0xfff9f1);
        // Authored "off" panels are switched on at night. Match the .86
        // relative output of their lamp sources in bake-school-field.mjs.
        material.emissiveIntensity = rc07Lighting ? 2.45 * (material.name.endsWith('off') ? .86 : 1)
          : material.name.endsWith('off') ? 2.7 : 2.25;
      } else if (rc07Lighting && material.name === 'V77 · Тёплая нить 2900 K') {
        // The chandelier's glass and filament are separate parts. Do not
        // clip the filament to the white of the fluorescent panels.
        material.emissive.setRGB(1.,.53,.17);
        material.emissiveIntensity = 2.2;
      } else if (rc07Lighting && material.name === 'V77 · Стекло подвесок') {
        material.emissiveIntensity *= .41;
      } else if (/^(blind|roller_blind|vertical_blind|stair_blind|laptop_screen|tv_screen)/.test(material.name)) {
        material.emissiveIntensity *= .025;
      } else if (/^(led_rim|values_panel)/.test(material.name)) {
        material.emissiveIntensity *= .24;
      }
    }
    if (floor) lightSchoolMaterial(material,'surfaceWorld');
    else if (pane) lightSchoolMaterial(material,'panelWorld');
    else if (!atriumCanopy && !lamp && !material.transparent) lightSchoolMaterial(material,'bakeWorld');
    const worldPosition = floor ? 'surfaceWorld' : 'bakeWorld';
    if (!material.map && /^(granite|granite_tile_(?:dark|light)|stair)$/.test(material.name)) {
      stoneGrain(material, stone, worldPosition);
    }
    if (hasStairLanding) lightStairLanding(material, worldPosition);
    eveningReceiver(material);
    material.needsUpdate = true;
  }
}
