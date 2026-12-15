// Single-camera adaptation of living-school/src/vhs.js, embedded in
// dist/living-school.html. No cut/morph, second render target or timer.
// A stored game effects switch takes precedence over the initial menu choice.
export function livingTapeProfile(browser = globalThis.window) {
  const device = browser?.navigator;
  const constrained = (device?.deviceMemory || 8) < 4 || (device?.hardwareConcurrency || 8) <= 4;
  let preset = constrained ? 'lite' : 'full', reduced = false;
  try {
    const saved = browser?.localStorage?.getItem('nis-living-vhs-v2');
    if (['full', 'lite', 'off'].includes(saved)) preset = saved;
    reduced = browser?.localStorage?.getItem('nis-living-reduced-v2') === 'true';
  } catch {} // Storage can be blocked in an embedded browser.
  return {preset, reduced};
}

// The main signal already gets the game's AgX and sRGB transforms. The six
// neighbouring taps come from linear HDR (the preview instead stores display
// RGB). A rational fit to the neutral AgX 1.04 response avoids six more AgX
// evaluations per pixel. No extra samples beyond the old eight-tap bloom.
export const livingTapeFunctions = `
  const vec3 tapeY = vec3(.299,.587,.114);
  float tapeHash(vec2 p) {
    vec3 b = fract(p.xyx*vec3(.1031,.11369,.13787));
    b += dot(b,b.yzx+19.19);
    return fract((b.x+b.y)*b.z);
  }
  #ifdef SOFT_BLOOM
    vec3 tapeNeighbour(vec2 uv) {
      vec3 x = clamp(texture2D(image,uv).rgb * exposure,0.,16.);
      return clamp((x*(1.003*x+.236)-.00055)/(x*(x+.525)+.0201),0.,1.);
    }
    vec3 tapeOptical(vec3 direct, vec2 uv, vec2 unit, float edge) {
      vec2 dx = unit*vec2(1.36+edge*.41,.07);
      vec3 left = tapeNeighbour(uv-dx*1.36);
      vec3 right = tapeNeighbour(uv+dx*.91);
      vec3 signal = direct*.47+left*.33+right*.20;
      vec3 colour = signal+vec3(.82*dot(direct-signal,tapeY));
      vec2 wing = unit*vec2(3.2,2.0), crosswing = unit*vec2(-1.6,3.6);
      vec3 a = tapeNeighbour(uv+wing), b = tapeNeighbour(uv-wing);
      vec3 c = tapeNeighbour(uv+crosswing), d = tapeNeighbour(uv-crosswing);
      vec3 gate = vec3(.48);
      vec3 glow = .21*(max(vec3(0.),left-gate)+max(vec3(0.),right-gate))
                + .115*(max(vec3(0.),a-gate)+max(vec3(0.),b-gate)
                       +max(vec3(0.),c-gate)+max(vec3(0.),d-gate));
      return colour+glow*(1.-.74*clamp(dot(direct,tapeY),0.,1.));
    }
  #endif
`;

// Runs on redraw only. A zero tick freezes the field and suppresses weave
// for reduced motion. The existing scripted loss of tracking stays separate.
export const livingTapeField = `
  float frameRows = clamp(1./pixel.y,360.,900.);
  float field = mod(floor(tick*24.),2048.);
  float tapeLine = 0., crease = 0.;
  vec2 filmUnit = pixel*clamp(frameRows/600.,.78,1.6);
  #ifdef SOFT_BLOOM
    float rowId = floor(screenUv.y*frameRows);
    tapeLine = tapeHash(vec2(rowId,field+53.))-.5;
    if (tick>0. && damage<=0.) {
      float reel = floor(tick/27.);
      float phase = (mod(tick,27.)-6.5-tapeHash(vec2(reel,91.))*28.4)/.21;
      if (phase>=0. && phase<1.) {
        float centre = .21+.5*tapeHash(vec2(reel+12.,3.))+.095*phase;
        crease = (1.-smoothstep(.001,.015,abs(screenUv.y-centre)))*4.*phase*(1.-phase);
      }
      float deck = tapeHash(vec2(floor(rowId/19.),field))-.5;
      sourceUv.x += filmUnit.x*(tapeLine*.23+deck*.16+crease*(2.8+2.*tapeLine));
    }
  #endif
`;

// The same Full/Lite dye, highlight shoulder and carrier as the Look Around
// viewer, evaluated after colour conversion; Off bypasses the entire signal.
export const livingTapeFinish = `
  if (effect>0.) {
    vec2 edge = screenUv-.5;
    float r2 = dot(edge,edge);
    vec3 colour = gl_FragColor.rgb;
    #ifdef SOFT_BLOOM
      const float full = 1.;
      colour = tapeOptical(colour,sourceUv,filmUnit,r2);
    #else
      const float full = 0.;
    #endif
    float light = clamp(dot(colour,tapeY),0.,1.);
    float toe = 1.-smoothstep(.015,.25,light);
    colour = mix(vec3(light),colour,.955+.027*light);
    colour = (colour-.28)*(1.018+full*.026)+.28;
    colour += vec3(.010,.016,.020)*toe + vec3(.009,.004,-.004)*light*light;
    colour -= max(colour-.78,vec3(0.))*.24;
    colour *= 1.02-(.25+.21*full)*r2-(.15*full)*r2*r2;
    float seed = mod(field*11.,997.);
    vec2 film = gl_FragCoord.xy;
    vec2 grainPos = floor(film/max(1.,frameRows/675.));
    float n = tapeHash(grainPos+vec2(seed,field))-.5;
    float iso = 1.-smoothstep(.17,.86,light);
    float residual = n*(.027+.013*iso);
    #ifdef SOFT_BLOOM
      float n2 = tapeHash(floor(film*vec2(.54,.79))+vec2(field+19.,seed))-.5;
      float chroma = tapeHash(floor(film*vec2(.26,.51))+vec2(seed-7.,field+23.))-.5;
      residual = n*(.044+.026*iso)+n2*(.018+.015*iso)+tapeLine*.011;
      residual += crease*(.044+n*.129);
      colour += vec3(.020,-.004,-.016)*chroma*(.45+iso);
    #endif
    gl_FragColor.rgb = clamp(colour+residual,0.,1.);
  }
`;
