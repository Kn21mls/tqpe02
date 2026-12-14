// The diagonal stairwell shared by the two exports was unlit in the night
// bake. Reuse the existing PBR receivers and world-space varyings: no extra
// shadow maps, render passes, wall geometry or image assets.
const receivers = new Map([
  ['wall_stair', 'plaster'],
  ['V74 • Стенки лестницы по фото', 'return'],
  ['V74 • Светлая подшивка марша', 'return'],
  ['V74 • Дерево дверной коробки', 'return'],
  ['V74 • Красная кромка ступени', 'return'],
  ['V74 • Светлый профиль ступеней', 'return'],
  ['stainless', 'rail'],
  ['V74 • Нержавеющие окантовки', 'rail'],
  ['stair', 'stone'],
  ['granite_tile_light', 'stone'],
  ['room_service', 'return']
]);

// Opaque diffusing glass and vertical blinds on the inside face only.
// Analytic pixel coverage lets the slats merge into an even glow at distance.
const diffuser = `
  if (abs(p.z-4.745) < .024 && n.z < -.8) {
    vec2 frame = abs(p.xy - vec2(0.,3.075)) - vec2(.98,.605);
    float edge = max(frame.x, frame.y);
    float glass = 1. - smoothstep(-aa, aa, edge);
    float surround = 1. - smoothstep(.044-aa, .044+aa, edge);
    float slat = fract((p.x+.98) / .098);
    float fold = smoothstep(.0,.12,slat)*(1. - smoothstep(.78,1.,slat));
    float seam = mix(fold,.82,smoothstep(.008,.055,aa));
    float middle = smoothstep(.009-aa,.023+aa,abs(p.x));
    float top = smoothstep(2.4,3.74,p.y);
    vec3 sky = mix(vec3(1.32,1.29,1.15),vec3(1.96,2.26,2.64),top);
    float glow = (.74+.48*seam) * (.35+.65*middle);
    totalEmissiveRadiance += vec3(.22,.205,.175)*surround + sky*glass*glow;
    reflectedLight.indirectDiffuse *= 1. - .45*surround;
  }
`;

const stone = `
  // The two flights rise 2.025 m per twelve risers. Only the upper
  // centimetre catches the edge light; don't paint stripes on the landings.
  if (p.z > 1.70 && p.z < 4.04 && p.y > .025) {
    float rise = .16875;
    float lip = abs(fract((p.y+.002) / rise + .5) - .5)*rise;
    float nosing = (1. - smoothstep(.004,.013 + aa,lip))
                 * (1. - smoothstep(.012,.054,aa)) * (1. - abs(n.y));
    reflectedLight.indirectSpecular += vec3(.24,.27,.30)*nosing*visible;
  } else if (n.y > .85 && p.z > -1.19) {
    // Sparse grout joints and a broad, view-dependent window reflection.
    vec2 edge = (.5 - abs(fract(p.xz/.6)-.5))*.6;
    float grout = .29 * (1.-smoothstep(0.,.002+aa,min(edge.x,edge.y)))
                * (1.-smoothstep(.012,.08,aa));
    reflectedLight.indirectDiffuse *= 1.-grout;
    vec3 r = reflect(-eye,n);
    vec2 deviation = (r.xy*toLight.z - toLight.xy*r.z) / max(.65,toLight.z);
    float lobe = exp2(-dot(deviation*vec2(7.,3.),deviation))*max(0.,r.z);
    reflectedLight.indirectSpecular += vec3(.117,.142,.17)*lobe*visible*(1.-grout);
  }
`;

const rail = `
  // Reflected bands of bright window, shaded wall and darker stone wrap
  // around the curved steel, so the highlight travels as the eye moves.
  vec3 r = reflect(-eye,n);
  float stripe = exp2(-45.*(r.y-.21)*(r.y-.21));
  float glint = pow(max(0.,dot(r,toLight)*inversesqrt(.02+dist2)),10.);
  vec3 reflection = vec3(.23,.19,.14)*max(0.,r.y) + vec3(.86,.94,1.)*(stripe*.85+glint*1.8);
  reflectedLight.indirectSpecular += material.specularColor*reflection*visible;
`;

export function lightStairLanding(material, position) {
  const type = receivers.get(material.name);
  if (!type || !material.isMeshStandardMaterial || material.transparent) return;
  const detail = {plaster:diffuser, stone, rail}[type] || '';
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.customProgramCacheKey = () => key.call(material) + '-landing-' + type + '-' + position;
  material.onBeforeCompile = (shader,renderer) => {
    compile.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', `
      {
        // Local right, up and into the stair from the original threshold.
        const mat3 basis = mat3(-.70710678,0.,-.70710678, 0.,1.,0., -.70710678,0.,.70710678);
        vec3 p = basis*(${position}-vec3(31.5625,3.61,42.7225));
        float aa = clamp(.42*length(fwidth(p)),.0008,.12);
        if (abs(p.x)<1.31 && p.z > -1.32 && p.z < 4.8 && p.y > -.04 && p.y < 4.06) {
          vec3 n = basis*inverseTransformDirection(normal,viewMatrix);
          vec3 eye = basis*normalize(cameraPosition-${position});
          vec3 toLight = vec3(0.,3.075,4.74)-p;
          float dist2 = dot(toLight,toLight);
          float direct = max(0.,dot(n,toLight)*inversesqrt(dist2+.04));
          float reach = 1./(1.+dist2*.15);
          // The left return flight occludes the light below its sloping soffit.
          float soffit = 1.-smoothstep(1.64,2.12,p.y - max(0.,4.02-p.z)*.86);
          float shade = (1.-smoothstep(-.44,.20,p.x))*smoothstep(.45,2.7,p.z)*soffit;
          float visible = (1.-.76*shade)*smoothstep(-1.32,-.96,p.z);
          // Fade out on the backs of the side walls, not the rooms beyond.
          visible *= 1.-smoothstep(1.22,1.30,abs(p.x));
          float contact = mix(.42,1.,max(smoothstep(0.,.19,p.y),n.y));
          float corner = min(1.19-abs(p.x),4.745-p.z);
          contact *= 1. - .42*max(n.y,0.)*(1.-smoothstep(0.,.19,corner));
          vec3 bounce = vec3(.32,.29,.24) * (.33 + reach);
          vec3 skyLight = vec3(1.05,1.19,1.38) * (.24 + direct) * reach;
          reflectedLight.indirectDiffuse += material.diffuseColor*(bounce+skyLight)*visible*contact;
          ${detail}
        }
      }
      #include <aomap_fragment>`);
  };
}
