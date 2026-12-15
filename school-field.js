import {Data3DTexture, LinearFilter, RGBAFormat} from 'three';
import {corridorShade} from './corridor-lights.js';

export const rc07Lighting = typeof NIS_RC07 !== 'undefined' && NIS_RC07;
export const fieldDigest = rc07Lighting
  ? 'dd9b24c8d628e0aac8775b1f3d6ed13881e957d46869c39babedc2abccd8f5da'
  : 'd61c2ff1fe8ce791fad3e165a74e39bf0a0a3c1cb1df8f81c4e3c0f63e8d0e66';
const field = {value:null};
const actors = new WeakSet();
// Zero favours directional light; one favours softer, diffuse return. The
// review hook is deliberately local, never a public URL or gameplay option.
const eveningBalance = {value:.5};
if (rc07Lighting && typeof window !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname)) {
  window.nisEveningBalance = eveningBalance;
}

// A single trilinear fetch rather than a light loop or shadow draw. Use the
// original Cycles receivers alone if a school export has moved or is missing.
export async function loadSchoolField(hash, request = fetch) {
  if (hash !== fieldDigest || typeof DecompressionStream !== 'function') return null;
  try {
    const response = await request('school-field-' + hash.slice(0,16) + (rc07Lighting ? '-r2' : '') + '.bin');
    if (!response.ok) return null;
    const stream = response.body.pipeThrough(new DecompressionStream('deflate'));
    const raw = new Uint8Array(await new Response(stream).arrayBuffer());
    if (raw.length !== 256*192*24*4) return null;
    const texture = new Data3DTexture(raw,256,192,24);
    texture.format = RGBAFormat;
    texture.minFilter = texture.magFilter = LinearFilter;
    texture.needsUpdate = true;
    field.value = texture;
    return texture;
  } catch { return null; }
}

// Real lamp flux and the old floor receivers both contain direct light. Keep
// a fraction of their shared energy instead of adding both contributions at
// full strength. Preserve fallback light where the field has no coverage.
const eveningResponse = `
        float balance = clamp(eveningBalance,0.,1.);
        float underside = smoothstep(.42,.88,-nw.y);
        float presence = smoothstep(.02,.24,max(flux.r,flux.g));
        float diffuseReturn = mix(.14,.235,balance);
        float directional = mix(.58,.43,balance);
        vec3 keyLight = material.diffuseColor * flux * (diffuseReturn + directional*key);
        vec3 bakedLight = reflectedLight.indirectDiffuse * mix(mix(.87,1.,balance),1.,presence);
        vec3 overlap = min(bakedLight,keyLight) * mix(.6,.3,balance);
        // Recessed panels face down: the tile around a diffuser sees only
        // light bounced from below, not another direct ceiling source.
        reflectedLight.indirectDiffuse = (bakedLight + keyLight - overlap)
          * (1. - underside*mix(.44,.30,balance));
        // Living School's prepareAfterHours uses hand-selected lamp pools
        // in each fixed shot. For a moving player use the occlusion-tested
        // fluorescent and pendant channels at this surface instead. Their
        // footprints stay in place, even across a streaming boundary.
        float pendant = smoothstep(.002,.038,energy.y);
        float fitting = smoothstep(.10,.65,flux.b);
        float practical = max(pendant,fitting);
        float depthFade = smoothstep(36.,484.,dot(vViewPosition,vViewPosition));
        float fill = .41-.13*depthFade+.39*practical+.115*key*practical;
        // The preview's paint is display RGB. Convert the relative gain
        // back to linear before applying it to light, not to the texture.
        vec3 tint = mix(vec3(.69,.83,.96),vec3(.93,.96,.97),fitting);
        tint = mix(tint,vec3(1.36,1.03,.69),pendant);
        reflectedLight.indirectDiffuse *= fill*fill*tint;
        reflectedLight.indirectDiffuse += material.diffuseColor * vec3(.005,.006,.007)*(1.-practical);
        reflectedLight.indirectSpecular *= .53 + .30*practical;
        reflectedLight.indirectSpecular += flux * (material.specularColor *
          (.16 + lobe*(.32+.68*gloss)) + rim*.038*gloss)*fill;
      `;

export function lightSchoolMaterial(material, position = 'actorWorld') {
  if (!field.value || !material.isMeshStandardMaterial) return;
  const actor = position === 'actorWorld';
  if (actor) {
    if (actors.has(material)) return;
    actors.add(material);
  }
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey;
  const evening = rc07Lighting && !actor;
  const glass = position === 'panelWorld';
  material.customProgramCacheKey = () => key.call(material) + '-field-' + position;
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
    if (evening) shader.uniforms.eveningBalance = eveningBalance;
    shader.fragmentShader = 'uniform highp sampler3D schoolIrradiance;\n' +
      (evening ? 'uniform float eveningBalance;\n' : '') + shader.fragmentShader.replace('#include <aomap_fragment>', `
      {
        vec3 nw = inverseTransformDirection(normal, viewMatrix);
        // Step into the room, away from the slab and the back of the wall.
        vec3 probe = (${position}.xzy + nw.xzy * .38) / vec3(140.8,96.,12.);
        vec4 sampleLight = texture(schoolIrradiance,probe);
        vec2 energy = sampleLight.rg * sampleLight.rg * 1.23;
        vec2 moment = (sampleLight.ba * 255. - 128.) / 126.;
        vec3 incident = normalize(vec3(moment.x, .68, moment.y));
        vec3 radiance = energy.x * ${evening ? 'vec3(1.,.988,.962)' : 'vec3(.80,.96,1.16)'} + energy.y * vec3(1.45,1.,.58);
        // A broad source, a much weaker floor return and a grazing reflection.
        vec3 flux = radiance / (vec3(.39)+radiance);
        float key = max(0., dot(nw,incident));
        float returnLight = .18 + .02 * nw.y;
        vec3 eyeRay = normalize(cameraPosition - ${position});
        float sheen = max(dot(reflect(-eyeRay,nw),incident),0.);
        float gloss = 1. - roughnessFactor;
        float lobe = pow(sheen, 5.+gloss*gloss*45.);
        float rim = pow(1.-clamp(dot(nw,eyeRay),0.,1.),4.);
        ${evening ? (glass ? `
        // The sharp reflected panels are supplied by the atlas, not by a
        // bright diffuse wash on both sides of the glazing.
        reflectedLight.indirectDiffuse *= .56;
        reflectedLight.indirectSpecular += flux * material.specularColor * (.13+.4*lobe);
        ` : eveningResponse) : `
        reflectedLight.indirectDiffuse *= vec3(.90,.96,1.02);
        reflectedLight.indirectDiffuse += material.diffuseColor * flux * (returnLight + key*.44);
        reflectedLight.indirectSpecular += flux * (material.specularColor * (.23 + lobe*(.48+gloss)) + rim*.075*gloss);
        `}
      }
      #include <aomap_fragment>`);
  };
}
