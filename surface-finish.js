// Adapted from the Wave 23 surface trial. Four tileable height/finish fields share one linear RGBA8 texture.
// Hook into the stock PBR materials after their authored color and school lighting hooks.
import * as T from 'three';

export const surfaceFinishSize = 128;
export const rc07FinishSize = 256;
const glaze = {channel:'g', repeat:[2.6, 2.6], contrast:.34, roughness:.19, relief:.00020};
const lime = {channel:'r', repeat:[1.4, 1.4], contrast:.16, roughness:.14, relief:.00014};
const fiber = {channel:'r', repeat:[3.8, 3.8], contrast:.25, roughness:.12, relief:.00023};
const oak = {channel:'b', repeat:[2.45, .52], contrast:.49, roughness:.20, relief:.00016};
const maple = {channel:'b', repeat:[2.45, .52], contrast:.17, roughness:.20, relief:.00016};
const brushed = {channel:'a', repeat:[.82, 33], contrast:.23, roughness:.24, relief:.00008};
const lacquer = {channel:'g', repeat:[1.45,1.45], contrast:.12, roughness:.27, relief:.00014};
const finishes = Object.freeze({lacquer,glaze, lime, fiber, oak, maple, brushed});
const hallFinishes = new Map([
  ['Oral • Керамогранит','glaze'], ['Oral • Плитка у стола','glaze'],
  ['Oral • Известняк','glaze'], ['Oral • Терракота','glaze'], ['Oral • Синий сланец','glaze'],
  ['Oral • Гипс','lime'],
  ['Oral • Медовый дуб','oak'], ['Oral • Шпон','oak'],
  ['Oral • Экокожа • овсяная','fiber'], ['Oral • Сатин','brushed'],
]);

export function surfaceFinishProfile(name, rc07 = false) {
  if (rc07 && hallFinishes.has(name)) return hallFinishes.get(name);
  if (/^(locker_door(?:_\d+)?|locker_steel|f3_cabinet_blue)$/.test(name)) return 'lacquer';
  if (/^(floor_f[12]|stair|room_305_floor|f3_lino_light|granite(?:_tile_(?:dark|light))?|85 · Керамика • швы и глазурь|90 · Серый гранит боковых колонн|85 · Серый гранит • полировка)$/.test(name)) return 'glaze';
  if (/^(wall_int|wall_class|wall_stair|wall_hall_greyblue|wall_305_plaster|V74 • Стенки лестницы по фото|77 · Серая штукатурка)$/.test(name)) return 'lime';
  if (/^(ceiling(?:_diag)?|V74 • Светлая подшивка марша|78 · Минеральные плиты)$/.test(name)) return 'fiber';
  if (/^(door_oak|cabinet_oak|wood_desk|V74 • Дерево дверной коробки|desk_laminate_305_(?:sides|top)|desk_laminate(?:\.\d{3})?|chair_beech(?:\.\d{3})?|kz_plywood_birch)$/.test(name)) return 'oak';
  if (/^hall_maple$/.test(name)) return 'maple';
  if (/^(steel_legs|f3_brass_handle|V74 • Нержавеющие окантовки|stainless|aluminium(?:\.\d{3})?|77 · Стальная фурнитура|V54 • Нержавейка поручней|V77 · Полированная сталь перил)$/.test(name)) return 'brushed';
  return null;
}

export const surfaceFinishAllowed = quality => quality === 'medium' || quality === 'high';

function lattice(x, y, seed) {
  let h = Math.imul(x ^ seed, 0x1f123bb5) ^ Math.imul(y ^ (seed >>> 12), 0x05491333);
  h = Math.imul(h ^ (h >>> 15), 0x045d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const mix = (a,b,t) => a + (b-a)*t;
const wrap = (i,n) => ((i % n) + n) % n;
const smooth = n => n*n*(3-2*n);
function field(u,v, nx,ny, seed) {
  const ox = u*nx, oy = v*ny, x = Math.floor(ox), y = Math.floor(oy);
  const at = (a,b) => lattice(wrap(a,nx),wrap(b,ny),seed);
  const a = mix(at(x,y), at(x+1,y), smooth(ox-x));
  const b = mix(at(x,y+1), at(x+1,y+1), smooth(ox-x));
  return mix(a,b,smooth(oy-y));
}
const byte = n => Math.round(255*Math.max(0, Math.min(1,n)));

export function makeSurfaceFinishTile(n = surfaceFinishSize) {
  const data = new Uint8Array(n*n*4);
  for (let y=0; y<n; y++) for (let x=0; x<n; x++) {
    const u=(x+.5)/n, v=(y+.5)/n, grain = lattice(x,y,4139)-.5;
    const chip = field(u,v,47,39,8159);
    const roller = field(u,v,5,4,18031)-.5;
    const pores = field(u,v,24,24,5393)-.5;
    const drift = .035 * (field(u,v,4,3,4411)-.5) + .014 * (field(u,v,7,7,2337)-.5);
    const oakU = u + drift + .027 * (field(u,v,5,6,7391)-.5);
    // Long interleaved ribbons plus fine pores, not repeating straight stripes.
    const wood = .54 * (field(oakU,v,19,3,9679)-.5) +
      .35 * (field(oakU,v,54,8,5949)-.5) + .14 * (field(oakU,v,13,5,6011)-.5);
    const lines = field(u,v,7,49,1949)-.5;
    const i = 4*(x+n*y);
    data[i]   = byte(.5 + .54*roller + .40*pores + .13*grain - .13*Math.max(0,chip-.73));
    data[i+1] = byte(.5 + .39*(field(u,v,12,17,1471)-.5) + .64*(chip-.5) + .17*grain);
    data[i+2] = byte(.5 + wood + .09*grain);
    data[i+3] = byte(.5 + .61*lines + .17*grain);
  }
  // Preserve the original material palette at distance: the last mip is
  // neutral rather than a material-wide brightness or roughness retune.
  for (let channel=0; channel<4; channel++) {
    let sum=0;
    for (let i=channel; i<data.length; i+=4) sum+=data[i];
    const shift=Math.round(127.5-sum/(n*n));
    for (let i=channel; i<data.length; i+=4) data[i]=Math.max(0,Math.min(255,data[i]+shift));
  }
  return data;
}

export function createSurfaceFinish(model, {rc07 = false} = {}) {
  const size = rc07 ? rc07FinishSize : surfaceFinishSize;
  const data = rc07 ? null : makeSurfaceFinishTile(size);
  const texture = new T.DataTexture(data,size,size,T.RGBAFormat);
  texture.name = 'nis-surface-finish';
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  if (data) texture.needsUpdate = true;
  const seen = new Set(), counts = {}, hooks = [];
  model.traverse(mesh => {
    if (!mesh.isMesh || mesh.isSkinnedMesh) return;
    for (const m of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) {
      const type = surfaceFinishProfile(m?.name, rc07);
      if (!type || seen.has(m) || !m.isMeshStandardMaterial || m.transparent ||
          m.transmission > 0 || m.normalMap || m.bumpMap || m.flatShading) continue;
      seen.add(m);
      counts[type] = (counts[type] || 0) + 1;
      hooks.push(hookFinish(m, finishes[type], type, texture));
    }
  });
  let enabled = null;
  const setEnabled = state => {
    if (state === enabled) return;
    enabled = state;
    for (const hook of hooks) hook(state);
    if (!enabled) {
      if (texture.image.data) texture.dispose();
    } else {
      texture.image.data ??= makeSurfaceFinishTile(size);
      texture.needsUpdate = true;
    }
  };
  return {setEnabled, counts, bytes:size*size*4};
}

function hookFinish(material, profile, type, texture) {
  const compile = material.onBeforeCompile, cache = material.customProgramCacheKey;
  const finishCache = () => cache.call(material) + '-finish-v2-' + type;
  // Blend a rotated, broader mineral/roller field into ceramic and plaster.
  // The fields share a single texture; a second scale breaks up the repeating
  // grain at arm's length without a new sampler, download or larger tile.
  const strata = type === 'glaze' || type === 'lime' || type === 'fiber' ? `
      mat2 broad = mat2(.276, -.18, .18, .276);
      float pores = textureGrad(nisFinishTile, broad * nisFinishUv, broad * nisDx, broad * nisDy).${type === 'glaze' ? 'r' : 'g'} - .5;
      nisFinishHeight += pores * .53;
  ` : '';
  const finishCompile = function(shader, renderer) {
    compile.call(this, shader, renderer);
    shader.uniforms.nisFinishTile = {value:texture};
    // Local position keeps finish fixed to the furniture as it translates/rotates.
    // Merged static meshes in the packed map already have metre-scale geometry.
    shader.vertexShader = 'varying vec3 nisFinishP; varying vec3 nisFinishN;\n' + shader.vertexShader
      .replace('#include <project_vertex>', `
        nisFinishP = transformed;
        nisFinishN = objectNormal;
        #include <project_vertex>
      `);
    const [rx,ry] = profile.repeat.map(n=>n.toFixed(4));
    shader.fragmentShader = `
      varying vec3 nisFinishP;
      varying vec3 nisFinishN;
      uniform sampler2D nisFinishTile;
    ` + shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      vec2 nisFinishUv;
      vec3 nisFinishAxis = abs(nisFinishN);
      if (nisFinishAxis.y >= max(nisFinishAxis.x, nisFinishAxis.z)) {
        nisFinishUv = nisFinishP.xz;
      } else if (nisFinishAxis.x > nisFinishAxis.z) {
        nisFinishUv = nisFinishP.zy;
      } else {
        nisFinishUv = nisFinishP.xy;
      }
      nisFinishUv *= vec2(${rx},${ry});
      // textureGrad gives stable mip choice even at a face transition.
      vec2 nisDx = dFdx(nisFinishUv), nisDy = dFdy(nisFinishUv);
      float nisFinishHeight = textureGrad(nisFinishTile, nisFinishUv, nisDx, nisDy).${profile.channel} - .5;
      ${strata}
      diffuseColor.rgb *= 1. + nisFinishHeight * ${profile.contrast.toFixed(4)};
      roughnessFactor = clamp(roughnessFactor + nisFinishHeight * ${profile.roughness.toFixed(4)}, .08, 1.);
    `).replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      // Surface-gradient height perturbation, so no second normal texture/tangent buffer.
      // Limit both range and slope: it is finish, not changed geometry.
      float nisHeight = nisFinishHeight * ${profile.relief.toFixed(6)};
      float nisHeightDx = dFdx(nisHeight), nisHeightDy = dFdy(nisHeight);
      vec3 nisPosDx = dFdx(-vViewPosition), nisPosDy = dFdy(-vViewPosition);
      vec3 nisR1 = cross(nisPosDy, normal), nisR2 = cross(normal, nisPosDx);
      float nisDet = dot(nisPosDx, nisR1);
      if (abs(nisDet) > .00000001) {
        vec3 nisSlope = sign(nisDet) * (nisHeightDx * nisR1 + nisHeightDy * nisR2) / abs(nisDet);
        normal = normalize(normal - nisSlope * min(1., .09 / max(length(nisSlope), .0001)));
      }
    `);
  };
  return enabled => {
    material.onBeforeCompile = enabled ? finishCompile : compile;
    material.customProgramCacheKey = enabled ? finishCache : cache;
    material.needsUpdate = true;
  };
}
