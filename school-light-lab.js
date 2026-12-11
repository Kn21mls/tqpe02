import * as T from 'three';
import {corridorStaticGLSL, fetchCorridorDepth} from './corridor-static-probe.js';
import {lockerStaticGLSL, fetchLockerDepth} from './locker-static-probe.js';
import {lockerStaticSources} from './corridor-static-probe-params.js';
import {corridorFade, corridorFixtureMaterial} from './corridor-lights.js';

// Spatial fixtures surveyed on the existing packed school, not edits to the map.
export const lightLabMap = 'd61c2ff1fe8ce791fad3e165a74e39bf0a0a3c1cb1df8f81c4e3c0f63e8d0e66';
const fixture = (x, y, z, reach = 8) => ({position: [x, y - .055, z], reach});
const regions = {
  corridor: {min: [68.9,3.55,28], max: [74.8,6.69,38.3], sources: [
    fixture(70.43,6.587,32.82), fixture(73.76,6.587,35.94),
  ]},
  atrium: {min: [64.1,.02,37], max: [78.2,4.65,51.4], sources: [
    // Two different heights: an actual ceiling panel and the lower ring of the chandelier.
    fixture(66.73,3.207,42.55,9), fixture(70.86,3.00,44.76,10),
  ]},
  classroom: {min: [75.8,3.55,22.3], max: [84.35,6.91,34.3], sources: [
    fixture(81.35,6.795,27.8), fixture(80.90,6.795,25.85),
  ]},
  stair: {min: [82.7,1.5,28.2], max: [90.0,6.91,35.8], sources: [
    fixture(85.30,6.795,33.95,9), fixture(85.95,6.795,30.95,9),
  ]},
  dark: {min: [14.8,3.55,25.0], max: [23.8,6.91,36.5], sources: [
    fixture(19.45,6.795,29.48), fixture(17.65,6.795,30.38),
  ]},
};

const lockerSources = lockerStaticSources.map(position => ({position}));
const lockerPowers = [2.9,3.0,2.75];
export const lightLabViews = {
  locker: {position:[86.09,5.20,41.19],target:[97.26,4.95,52.36],region:'locker'},
  corridor: {position: [71.35,5.19,30.45], target: [70.6,4.65,40.6], region: 'corridor'},
  atrium: {position: [71.6,1.55,40.8], target: [69.9,1.3,46.9], region: 'atrium'},
  classroom: {position: [82,5.18,33], target: [81.05,4.60,26], region: 'classroom'},
  stair: {position: [84.34,5.18,33.64], target: [87.8,3.9,30.6], region: 'stair'},
  dark: {position: [21.26218,5.2,31.570709], target: [17.38,4.55,30.68], region: 'dark'},
  character: {position: [71.35,5.19,30.45], target: [70.83,4.64,33.3], region: 'corridor',
    pupil: [70.83,3.61,33.3]},
};

const linear = (ambient, powers, beam, aim, colors) => ({ambient, powers, beam, aim, colors});
const presets = {
  baseline: null,
  'locker-baked': null,
  baked: linear(.86, [4.2, 3.6], [0,0], [[0,0],[0,0]], [0xffffff,0xffffff]),
  // Both fluorescent sources contribute, broad penumbra and moderate existing bounce.
  fluorescent: linear(.53, [42, 38], [.79, .78], [[.35, .10], [-.32, -.30]], [0xf4f7ff, 0xf1f5ff]),
  // A single live strip and much less indirect fill. Keep unlit zones legible.
  liminal: linear(.22, [67, 0], [.62, .7], [[-.45,.35], [0,0]], [0xe7efff,0xe7efff]),
  // Walk into a narrow warm pool; deeper cold area in a different part of the frame.
  analog: linear(.31, [12, 81], [.7, .50], [[.75,1.6], [-.85,1.55]], [0xf1f3ff, 0xffc38a]),
};
export const lightLabModes = Object.keys(presets);

export function requestedLightLab(host, search) {
  if (!['localhost','127.0.0.1','[::1]'].includes(host)) return null;
  const mode = new URLSearchParams(search).get('schoolLightLab');
  return Object.hasOwn(presets, mode) ? mode : null;
}
export function canUseLightLab(request, digest, solo, multiplayer, quality) {
  return Object.hasOwn(presets, request) && digest === lightLabMap && solo === true && !multiplayer && quality !== 'potato';
}

export function powerUnderCue(source, power, cue = corridorFade.value) {
  let loss = 0;
  for (const slot of cue) {
    const [x, y, z] = source.position;
    if (Math.abs(y + .055 - slot.y) < .28) {
      loss = Math.max(loss, slot.w * (1 - T.MathUtils.smoothstep(Math.hypot(x - slot.x, z - slot.z), .40, .95)));
    }
  }
  return power * (1 - loss);
}

function regionAt(p) {
  return Object.entries(regions).find(([, {min,max}]) =>
    p.x > min[0] && p.y > min[1] && p.z > min[2] &&
    p.x < max[0] && p.y < max[1] && p.z < max[2])?.[0];
}

export function createSchoolLightLab(model, renderer, scene, {baked = false, locker = false, loadDepth = fetchCorridorDepth, loadLocker = fetchLockerDepth} = {}) {
  const lockerDepth = {value:null}, lockerPower = {value:new T.Vector3()};
  if (locker) loadLocker().then(texture => { lockerDepth.value = texture; }, () => {});
  const corridorDepth = {value:null}, corridorPower = {value:new T.Vector2()};
  if (baked) loadDepth().then(texture => { corridorDepth.value = texture; }, () => {});
  const minimum = {value:new T.Vector3()}, maximum = {value:new T.Vector3()};
  const ambient = {value:1}, lamp = {value:[new T.Vector4(),new T.Vector4()]};
  const shadowState = [];
  const tuned = new Set();
  // Scope patched indirect light/emission to the surveyed volume. Real direct light is
  // left to Three's BRDF and geometry shadows, not filtered in screen space.
  function wrap(material) {
    if (!material?.isMeshStandardMaterial || tuned.has(material)) return;
    tuned.add(material);
    const isFixture = corridorFixtureMaterial(material.name) || /Тёплая нить|Стекло подвесок/.test(material.name);
    const previous = material.onBeforeCompile, key = material.customProgramCacheKey;
    material.customProgramCacheKey = () => key.call(material) + (locker ? '|locker-depth1' : baked ? '|school-light-lab-depth1' : '|school-light-lab-v1');
    material.onBeforeCompile = (shader, renderer) => {
      previous.call(material, shader, renderer);
      Object.assign(shader.uniforms, {llMin:minimum,llMax:maximum,llAmbient:ambient,llLamp:lamp});
      if (locker) Object.assign(shader.uniforms,{llLockerDepth:lockerDepth,llLockerPower:lockerPower});
      if (baked) Object.assign(shader.uniforms, {llCorridorDepth:corridorDepth, llCorridorPower:corridorPower});
      shader.vertexShader = 'varying vec3 lightLabPosition;\n' + shader.vertexShader.replace('#include <project_vertex>', `
        vec4 llPosition = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          llPosition = instanceMatrix * llPosition;
        #endif
        lightLabPosition = (modelMatrix * llPosition).xyz;
        #include <project_vertex>`);
      shader.fragmentShader = `
        varying vec3 lightLabPosition;
        uniform vec3 llMin, llMax;
        uniform float llAmbient;
        uniform vec4 llLamp[2];
        ${baked ? corridorStaticGLSL : ''}
        ${locker ? lockerStaticGLSL : ''}
        float llRegion(vec3 p) {
          vec3 enter = smoothstep(llMin - vec3(.25,.2,.25),llMin + vec3(.7,.2,.7),p);
          vec3 exit = 1. - smoothstep(llMax - vec3(.7,.2,.7),llMax + vec3(.35,.35,.35),p);
          return enter.x * enter.y * enter.z * exit.x * exit.y * exit.z;
        }
        ` + shader.fragmentShader.replace('#include <aomap_fragment>', `
          #include <aomap_fragment>
          ${locker ? `if (dot(llLockerPower,vec3(1.)) > 0.) {
            float mask=llLockerMask(lightLabPosition);
            if (mask>.001) {
              vec3 llLockerNormal = inverseTransformDirection(normal,viewMatrix);
              reflectedLight.indirectDiffuse += mask*material.diffuseColor *
                llLockerIrradiance(lightLabPosition,llLockerNormal);
            }
          }` : ''}
          if (llAmbient < .999) {
            float llMask = llRegion(lightLabPosition);
            reflectedLight.indirectDiffuse *= mix(1., llAmbient, llMask);
            reflectedLight.indirectSpecular *= mix(1., clamp(llAmbient + .15,0.,1.), llMask);
            ${baked ? `if (llMask > .001 && max(llCorridorPower.x,llCorridorPower.y) > 0.) {
              vec3 llWorldN = inverseTransformDirection(normal, viewMatrix);
              reflectedLight.indirectDiffuse += material.diffuseColor * llMask *
                llCorridorIrradiance(lightLabPosition,llWorldN);
            }` : ''}
            ${isFixture ? `float llAlive = 0.;
              for (int k=0; k<2; ++k) {
                vec3 off = lightLabPosition - llLamp[k].xyz;
                float footprint = (1. - smoothstep(.37, .98, length(off.xz))) *
                  (1. - smoothstep(.16,.42,abs(off.y)));
                llAlive = max(llAlive, llLamp[k].w * footprint);
              }
              totalEmissiveRadiance *= mix(1., max(llAlive,.025), llMask);` : ''}
          }`);
    };
    material.needsUpdate = true;
  }
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    const surfaces = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    surfaces.forEach(wrap);
    // Transparent glass is a receiver, not an opaque blocker. Leave emitter geometry
    // out of depth so a thin panel does not shadow its own source beneath it.
    const caster = surfaces.every(m => !m.transparent && !corridorFixtureMaterial(m.name));
    shadowState.push({mesh, caster, cast:mesh.castShadow, receive:mesh.receiveShadow});
  });
  const lights = Array.from({length:2}, () => {
    const light = new T.SpotLight(0xffffff, 0, 8, .72, .65, 2);
    light.castShadow = true;
    light.shadow.camera.near = .075;
    light.shadow.mapSize.set(512,512);
    light.shadow.bias = -.00022;
    light.shadow.normalBias = .021;
    light.visible = false;
    scene.add(light,light.target);
    return light;
  });
  const bounce = scene.children.find(object => object.isHemisphereLight);
  const baseHemisphere = bounce?.intensity;
  const shadowEnabled = renderer.shadowMap.enabled;
  let shadowing = false;
  function enableShadows(on) {
    if (shadowing === on) return;
    shadowing = on;
    renderer.shadowMap.enabled = on || shadowEnabled;
    for (const {mesh,caster,cast,receive} of shadowState) {
      mesh.castShadow = on ? cast || caster : cast;
      mesh.receiveShadow = on || receive;
    }
  }
  return {
    configure(view, mode, {zone, off} = {}) {
      const lockerMode = mode === 'locker-baked';
      // World-space falloff already masks the actual receiving surfaces.
      // Gating the same lamps by camera position pops in visible light ahead
      // of the player before they reach that falloff. Only explicit locker
      // lab mode has a loaded atlas and can do any probe shading.
      const lockerActive = Boolean(lockerMode && lockerDepth.value && (!zone || zone === 'locker'));
      lockerPower.value.set(0,0,0);
      if (lockerActive) lockerSources.forEach((source,i) => lockerPower.value.setComponent(i, i === off ? 0 : powerUnderCue(source,lockerPowers[i])));
      const state = presets[mode];
      const name = state && (zone ?? regionAt(view.position));
      const staticMode = mode === 'baked';
      const region = name && (!staticMode || (name === 'corridor' && corridorDepth.value)) && regions[name];
      corridorPower.value.set(0,0);
      ambient.value = region ? state.ambient : 1;
      enableShadows(Boolean(region && !staticMode));
      if (bounce) bounce.intensity = region ? baseHemisphere * (.57 + state.ambient * .43) : baseHemisphere;
      if (region) {
        minimum.value.fromArray(region.min);
        maximum.value.fromArray(region.max);
      }
      for (let i=0; i<lights.length; i++) {
        const light = lights[i], source = region?.sources?.[i];
        const strength = source && i !== off ? powerUnderCue(source,state.powers[i]) : 0;
        light.visible = !staticMode && strength > .001;
        if (!source) continue;
        if (staticMode) corridorPower.value.setComponent(i,strength);
        const [x,y,z] = source.position;
        light.position.set(x,y,z);
        light.target.position.set(x + state.aim[i][0],Math.max(region.min[1],y - 3.2),z + state.aim[i][1]);
        light.color.set(state.colors[i]);
        light.distance = source.reach;
        light.intensity = strength;
        light.angle = state.beam[i];
        light.shadow.camera.far = source.reach;
        lamp.value[i].set(x,y+.055,z,Math.min(1,strength/(state.powers[i] || 1)));
      }
      return {region:lockerActive ? 'locker' : region ? name : null, spots:lights.filter(light=>light.visible).length, shadowResolution:shadowing ? 512 : 0, ...(staticMode || lockerMode ? {bakedActive:Boolean(region) || lockerActive} : {})};
    },
  };
}
