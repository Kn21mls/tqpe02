import {Data3DTexture, LinearFilter, RGBAFormat} from 'three';
import {corridorShade} from './corridor-lights.js';
import {addEveningLookup, installSkyline, skySheet} from './after-hours-field.js';
import {addClassroomEvening} from './classroom-evening.js';

export const rc07Lighting = typeof NIS_RC07 !== 'undefined' && NIS_RC07;
export const fieldDigest = rc07Lighting
  ? 'dd9b24c8d628e0aac8775b1f3d6ed13881e957d46869c39babedc2abccd8f5da'
  : 'd61c2ff1fe8ce791fad3e165a74e39bf0a0a3c1cb1df8f81c4e3c0f63e8d0e66';
const field = {value:null};
const actors = new WeakSet();
// A single trilinear fetch rather than a light loop or shadow draw. Use the
// original Cycles receivers alone if a school export has moved or is missing.
export async function loadSchoolField(hash, request = fetch, {soloMap = false} = {}) {
  if ((!soloMap && hash !== fieldDigest) || typeof DecompressionStream !== 'function') return null;
  try {
    const response = await request('school-field-' + hash.slice(0,16) + (rc07Lighting ? '-r2' : '') + '.bin');
    if (!response.ok) return null;
    const stream = response.body.pipeThrough(new DecompressionStream('deflate'));
    const raw = new Uint8Array(await new Response(stream).arrayBuffer());
    const size = 256*192*24*4, sky = skySheet.width*skySheet.rows*skySheet.layers;
    if (raw.length !== size && raw.length !== size + sky) return null;
    return raw.length > size ? installSchoolField(raw.slice(0,size),256,192,24,raw.slice(size)) : installSchoolField(raw,256,192,24);
  } catch { return null; }
}
// Every lit material shares this slot, so a sharper field can replace a small one in play.
// `skyline`: the roofs of a school that lets people out into the evening.
export function installSchoolField(raw, width, height, depth, skyline = null) {
  installSkyline(skyline);
  const texture = new Data3DTexture(raw,width,height,depth);
  texture.format = RGBAFormat;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  field.value?.dispose();
  field.value = texture;
  return texture;
}

export const currentSchoolField = () => field.value;

export function lightSchoolMaterial(material, position = 'actorWorld') {
  if (!field.value || !material.isMeshStandardMaterial) return;
  const actor = position === 'actorWorld';
  if (actor) {
    if (actors.has(material)) return;
    actors.add(material);
  }
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey;
  const evening = rc07Lighting && !actor, glow = actor && material.userData.ownGlow;
  material.customProgramCacheKey = () => key.call(material) + '-field-' + position + (glow ? '-glow' : '');
  material.onBeforeCompile = (shader,renderer) => {
    compile.call(material,shader,renderer);
    shader.uniforms.schoolIrradiance = field;
    if (actor) {
      shader.vertexShader = 'varying vec3 actorWorld;\n'+shader.vertexShader.replace('#include <project_vertex>', `
        actorWorld = (modelMatrix * vec4(transformed, 1.)).xyz;
        #include <project_vertex>`);
      shader.fragmentShader = 'varying vec3 actorWorld;\n'+shader.fragmentShader;
      corridorShade(shader, position);
    }
    shader.fragmentShader = 'uniform highp sampler3D schoolIrradiance;\n' + shader.fragmentShader.replace('#include <aomap_fragment>', `
      {
        vec3 nw = inverseTransformDirection(normal, viewMatrix);
        // Step into the room, away from the slab and the back of the wall.
        vec3 probe = (${position}.xzy + nw.xzy * .38) / vec3(140.8,96.,12.);
        vec4 sampleLight = texture(schoolIrradiance,probe);
        vec2 energy = sampleLight.rg * sampleLight.rg * 1.23;
        vec2 moment = (sampleLight.ba * 255. - 128.) / 126.;
        vec3 incident = normalize(vec3(moment.x, .68, moment.y));
        vec3 radiance = energy.x * ${evening ? 'vec3(1.,.988,.962)' : 'vec3(1.12,1.0,.80)'} + energy.y * vec3(1.45,1.,.58);
        ${evening ? 'radiance *= 1. - .44 * eveningPhysicsRoom(' + position + ');' : ''}
        ${actor ? `// People stand in the same dark stretches as the walls around them.
        float roomLight = 1.;
        if (eveningReady > 0.) {
          float storey = actorWorld.y < 3.35 ? 0. : actorWorld.y < 7.5 ? 1. : 2.;
          radiance *= mix(.40, 1., lampPool(actorWorld.xz, storey));
          // The hall's hanging bulbs are not on that circuit and still reach him.
          vec2 hall = actorWorld.xz-vec2(70.86,44.76);
          float bulbs = max(0.,1.-dot(hall,hall)*.009)*(1.-smoothstep(7.15,7.6,actorWorld.y));
          roomLight = mix(.29+.50*bulbs, 1., huntLit(actorWorld.xz, storey));
        }` : ''}
        // A broad source, a much weaker floor return and a grazing reflection.
        vec3 flux = radiance / (vec3(.39)+radiance);
        float key = max(0., dot(nw,incident));
        float returnLight = .18 + .02 * nw.y;
        vec3 eyeRay = normalize(cameraPosition - ${position});
        float sheen = max(dot(reflect(-eyeRay,nw),incident),0.);
        float gloss = 1. - roughnessFactor;
        float lobe = pow(sheen, 5.+gloss*gloss*45.);
        float rim = pow(1.-clamp(dot(nw,eyeRay),0.,1.),4.);
        reflectedLight.indirectDiffuse *= ${evening ? 'vec3(1.08,1.09,1.10)' : 'vec3(.90,.96,1.02)'};
        reflectedLight.indirectDiffuse += material.diffuseColor * flux * (returnLight + key*.44);
        reflectedLight.indirectSpecular += flux * (material.specularColor * (.23 + lobe*(.48+gloss)) + rim*.075*gloss);
        ${actor ? `// Dead lamps take everything with them: the bounce, the sheen, the sky.
        reflectedLight.indirectDiffuse *= roomLight;
        reflectedLight.indirectSpecular *= roomLight;${glow ? `
        // The faint light a student carries is there to be seen by, not to shine in a dead corridor.
        totalEmissiveRadiance *= mix(.30, 1., roomLight);` : ''}` : ''}
      }
      #include <aomap_fragment>`);
    if (actor) addEveningLookup(shader);
    if (evening) addClassroomEvening(shader);
  };
}
