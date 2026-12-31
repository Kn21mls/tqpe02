import {addEveningLookup, disturbance} from './after-hours-field.js';
import {renderQuality} from './render-quality.js';
import {corridorFade} from './corridor-lights.js';
import {rc07Lighting} from './school-field.js';
import {addClassroomEvening} from './classroom-evening.js';
import {installNightGrade, nightExposure, useNightGrade} from './night-grade.js';
import * as T from 'three';

const rc07FastReflection = {value: false};

// Fixture footprints come from the emissive meshes in the Blender map. A reflected ray
// samples the corresponding ceiling plane. Glass reads the sharp footprint. Floors read a
// mipmapped copy: the blur grows with roughness and ray length, the taps stretch toward the
// viewer (glossy streaks), and Schlick Fresnel fades them when looking down at the feet.
export function reflectCeilingPanels(material, atlas, glass, floor = {}) {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey;
  const upperGlass = rc07Lighting && glass && material.name === 'glass';
  material.customProgramCacheKey = () => key.call(material) +
    (upperGlass ? '-panel-transom' : glass ? '-panel-glass' : '-panel-floor');
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.uniforms.panelAtlas = {value: atlas};
    if (!glass) {
      shader.uniforms.panelPool = {value: floor.pool};
      shader.uniforms.floorGloss = {value: floor.gloss ?? 1};
      if (rc07Lighting) shader.uniforms.rc07FastReflection = rc07FastReflection;
    }
    // RC07 batches the glazing above the lockers with tall windows. Classify
    // vertices (not pixels): full-height panes then interpolate smoothly
    // instead of acquiring a sharp tinted band across the middle.
    const transom = upperGlass ? 'varying float transom;\n' : '';
    shader.vertexShader = transom + 'varying vec3 panelWorld;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      vec4 panelPosition = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        panelPosition = instanceMatrix * panelPosition;
      #endif
      panelWorld = (modelMatrix * panelPosition).xyz;
      ${upperGlass ? `
        float paneHeight = panelWorld.y - (panelWorld.y < 3.3 ? 0. : panelWorld.y < 7.4 ? 3.55 : 7.65);
        transom = smoothstep(1.94,2.14,paneHeight)*(1.-smoothstep(2.95,3.35,paneHeight));` : ''}
      #include <project_vertex>`);
    shader.fragmentShader = shader.fragmentShader.replace('uniform vec4 corridorFade[3];', '');
    shader.uniforms.corridorFade = corridorFade;
    shader.uniforms.panelDisturbance = disturbance;
    // Match the atlas encoder's nearest-plane bins. A panel can be several
    // centimetres off the nominal plane; a fixture on a different tile must
    // never extinguish this reflection even at the same X/Z.
    const panelFade = `
      uniform vec4 corridorFade[3];
      uniform vec4 panelDisturbance;
      // A lamp that is out tonight leaves no streak on the floor or in a pane.
      float panelBurns(vec2 hit, float layer) {
        // The floor reads a wide blur of several lamps, a pane one sharp footprint.
        return eveningReady > 0. ? ${glass ? 'lampBurns' : 'lampPool'}(hit, layer < 1. ? 0. : layer < 4. ? 1. : 2.) : 1.;
      }
      float panelLayer(float y) {
        return y <= 4.8 ? 0. : y <= 6.7 ? 1. : y <= 7.35 ? 2.
          : y <= 8.625 ? 3. : y <= 10.175 ? 4. : 5.;
      }
      float panelLit(vec2 hit, float layer, float blur, float sampleEnergy) {
        if (sampleEnergy <= 0.) return 1.;
        float fixtureEnergy = 1.;
        ${rc07Lighting ? 'if (layer == 2.) fixtureEnergy -= .94 * eveningPhysicsFootprint(hit);' : ''}
        if (panelDisturbance.w > 0. && panelLayer(panelDisturbance.y) == layer) {
          vec2 delta = hit - panelDisturbance.xz;
          fixtureEnergy *= 1. - .95 * panelDisturbance.w * (1. - smoothstep(.42, 2.85, dot(delta, delta)));
        }
        if (corridorFade[0].w + corridorFade[1].w + corridorFade[2].w <= 0.) return fixtureEnergy;
        float dim = 0.;
        for (int i = 0; i < 3; i++) {
          vec4 fade = corridorFade[i];
          if (fade.w > 0. && panelLayer(fade.y) == layer) {
            vec2 offset = hit - fade.xz;
            // The outage stores the actual ray hit on the diffuser, not the
            // mesh centre. Include the panel footprint, plus a bounded blur
            // fringe for floor streaks, but leave the next fixture intact.
            float outer = .95 + min(blur * .45, .28);
            dim = max(dim, fade.w * (1. - smoothstep(.72, outer * outer, dot(offset, offset))));
          }
        }
        return fixtureEnergy * (1. - dim);
      }
    `;
    const floorPanel = `
      uniform sampler2D panelPool;
      uniform float floorGloss;
      ${rc07Lighting ? 'uniform bool rc07FastReflection;' : ''}
      float floorRough;
      vec2 floorAlong;
      float floorStretch;
      float ceilingPanel(vec3 ray, float height, vec2 tile) {
        if (ray.y < .025 || height < panelWorld.y) return 0.;
        float travel = (height - panelWorld.y) / ray.y;
        if (travel > ${floor.reach ?? 22}.) return 0.;
        vec2 hit = (panelWorld + ray * travel).xz;
        // Gloss cone: footprint on the ceiling grows with distance and roughness (atlas 5 px/m).
        float spread = max(travel * floorRough * ${(floor.cone ?? .35).toFixed(2)}, .25);
        float lod = log2(spread * 5.);
        float sum = 0.;
        ${rc07Lighting ? 'int taps = rc07FastReflection ? 2 : 4;' : 'const int taps = 4;'}
        for (int i = 0; i < 4; i++) {
          if (i >= taps) break;
          float t = taps == 2 ? (float(i) * 2. - 1.) * .58 : (float(i) - 1.5) / 1.5;
          vec2 footprint = hit + floorAlong * t * spread * floorStretch;
          vec2 uv = (footprint - vec2(4., 0.)) / vec2(128., 96.);
          float inside = step(0., uv.x) * step(uv.x, 1.) * step(0., uv.y) * step(uv.y, 1.);
          float energy = textureLod(panelPool, (clamp(uv, .002, .998) + tile) / vec2(3., 2.), lod).g * inside;
          sum += energy * panelLit(footprint, tile.x + tile.y * 3., spread, energy) * (1. - .4 * abs(t));
        }
        if (sum <= 0.) return 0.;
        return panelBurns(hit, tile.x + tile.y * 3.) * sum / (taps == 2 ? 1.536 : 2.93) * (1. - smoothstep(${((floor.reach ?? 22) * .55).toFixed(1)}, ${floor.reach ?? 22}., travel));
      }
    `;
    const glassPanel = `
      ${upperGlass ? 'float topPane;' : ''}
      float ceilingPanel(vec3 ray, float height, vec2 tile) {
        if (ray.y < .025 || height < panelWorld.y) return 0.;
        float travel = (height - panelWorld.y) / ray.y;
        if (travel > 19.) return 0.;
        vec2 hit = (panelWorld + ray * travel).xz;
        vec2 uv = (hit - vec2(4., 0.)) / vec2(128., 96.);
        if (any(lessThanEqual(uv, vec2(0.))) || any(greaterThanEqual(uv, vec2(1.)))) return 0.;
        vec2 fixture = texture2D(panelAtlas, (uv + tile) / vec2(3., 2.)).rg;
        // Both footprints are in the same atlas fetch. Frost the reflection
        // only on a transom; leave clear windows and door inserts sharp.
        float footprint = ${upperGlass ? 'mix(fixture.r,fixture.g,.54*topPane)' : 'fixture.r'};
        if (footprint <= 0.) return 0.;
        return footprint * panelBurns(hit, tile.x + tile.y * 3.) * panelLit(hit, tile.x + tile.y * 3., 0., footprint) * (1. - smoothstep(9., 19., travel));
      }
    `;
    shader.fragmentShader = transom + `
      uniform sampler2D panelAtlas;
      varying vec3 panelWorld;
    ` + panelFade + (glass ? glassPanel : floorPanel) + shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 reflectNormal = inverseTransformDirection(normal, viewMatrix);
      vec3 incidence = normalize(panelWorld - cameraPosition);
      vec3 reflected = reflect(incidence, reflectNormal);
      float cosView = abs(dot(incidence, reflectNormal));
      ${upperGlass ? 'topPane = transom * smoothstep(.78,.98,1.-abs(reflectNormal.y));' : ''}
      ${glass ? '' : `
        floorRough = clamp(roughnessFactor, .05, 1.);
        vec2 view = panelWorld.xz - cameraPosition.xz;
        floorAlong = length(view) > .001 ? normalize(view) : vec2(0., 1.);
        floorStretch = 1. + 3. * pow(1. - cosView, 2.);`}
      float panel = 0.;
      if (panelWorld.y < 2.95) {
        panel = ceilingPanel(reflected, 3., vec2(0.,0.));
      } else if (panelWorld.y < 7.25) {
        panel = max(ceilingPanel(reflected, 6.6, vec2(1.,0.)), ceilingPanel(reflected, 6.8, vec2(2.,0.)));
        ${rc07Lighting ? '' : 'panel = max(panel, ceilingPanel(reflected, 7.9, vec2(0.,1.)));'}
        panel = max(panel, ceilingPanel(reflected, 9.35, vec2(1.,1.)));
      } else {
        panel = max(ceilingPanel(reflected, 9.35, vec2(1.,1.)), ceilingPanel(reflected, 11., vec2(2.,1.)));
      }
      float grazing = pow(1. - abs(dot(incidence, reflectNormal)), 3.);
      ${upperGlass ? `
        // A dark transom transmits less of the HDR lamps in the next
        // room. Keep the visible-side reflection, particularly at a rake.
        float clearAlpha = min(.75, diffuseColor.a + panel*(.16+.2*grazing));
        diffuseColor.a = mix(clearAlpha,.923+.045*grazing,topPane);
        // A faint, broad return from the room prevents near-black glass
        // between luminaires without lifting the shadows on any other finish.
        vec3 roomReturn = vec3(.0078,.0076,.0073)*(1.+.24*grazing);
        outgoingLight = mix(outgoingLight,outgoingLight*.77+roomReturn,topPane);
        outgoingLight += vec3(1.,.98,.95)*panel*mix(.22+.2*grazing,.085+.12*grazing,topPane);
      ` : glass ? `
        diffuseColor.a = clamp(diffuseColor.a + panel * (.16 + grazing * .2), 0., .75);
        outgoingLight += vec3(1., .97, .93) * panel * (0.22 + grazing * .2);
      ` : `
        ${rc07Lighting ? `
        // An atlas ray alone has no knowledge of an intervening wall.
        // Require local support in the receiver's own diffuse lighting;
        // divide out surface colour so dark finishes still reflect.
        float localLight = dot(reflectedLight.indirectDiffuse,vec3(1.))
                         / max(.001,dot(material.diffuseColor,vec3(1.)));
        panel *= smoothstep(.045,.145,localLight);` : ''}
        float fresnel = .092 + .908 * pow(1. - cosView, 5.);
        outgoingLight += vec3(1., .98, .95) * min(panel * fresnel * floorGloss * ${(floor.strength ?? .5).toFixed(2)}, ${(floor.peak ?? .08).toFixed(3)});`}
      #include <opaque_fragment>`);
    addEveningLookup(shader);
    if (rc07Lighting) addClassroomEvening(shader);
  };
}

// Optional CPU-side render submission breakdown; does not wait for the GPU.
export function createNightOutput(renderer, onPassTiming, rc07 = rc07Lighting) {
  installNightGrade(renderer);
  const size = new T.Vector2();
  const target = new T.WebGLRenderTarget(1, 1, {
    type: renderer.extensions.has('EXT_color_buffer_float') ? T.HalfFloatType : T.UnsignedByteType,
    samples: 0,
  });
  const material = new T.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {image: {value: target.texture}, exposure: {value: 1}, film: {value: 0},
      frame: {value: new T.Vector3()}, prey: {value: new T.Vector3()}},
    vertexShader: `
      varying vec2 screenUv;
      void main() {
        screenUv = position.xy * .5 + .5;
        gl_Position = vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 screenUv;
      uniform sampler2D image;
      uniform float exposure, film;
      uniform vec3 frame, prey;
      float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453) - .5; }
      void main() {
        vec2 centre = screenUv - .5;
        float edge = dot(centre, centre);
        vec3 colour = texture2D(image, screenUv).rgb;
        if (film > 0.) {
          // A cheap lens: colours part slightly towards the corners, which also darken.
          vec2 split = vec2(film * edge * 3.2 / frame.x, 0.);
          colour.r = texture2D(image, screenUv + split).r;
          colour.b = texture2D(image, screenUv - split).b;
          colour *= 1. - film * edge * .72;
        }
        if (prey.x > 0.) {
          // The Hall Monitor's eyes: tired colours, blood at the rim, and a
          // centre left almost clean so the school stays readable.
          float light = dot(colour, vec3(.30, .59, .11));
          colour = mix(colour, vec3(light), prey.x * .26);
          float rim = smoothstep(.02, .46, edge * (1. + .10 * prey.z + .35 * prey.y));
          vec3 blood = mix(vec3(1.07, .93, .86), vec3(.98, .36, .27), rim);
          colour *= mix(vec3(1.), blood, prey.x) * (1. - prey.x * rim * (.08 + .20 * prey.y));
        }
        gl_FragColor = vec4(colour * exposure, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += film * .032 * grain(floor(screenUv * frame.xy) + frame.z);
      }`,
  });
  const screen = new T.Scene();
  screen.add(new T.Mesh(new T.PlaneGeometry(2, 2), material));
  const camera = new T.Camera();
  let direct = false, filmed = false, tick = 0, brightness = 1;
  return {
    // amount of the filter, how hard he is after someone, his breath -1..1.
    hunt(amount, chase = 0, breath = 0) { material.uniforms.prey.value.set(amount, chase, breath); },
    get direct() { return direct; },
    get sceneColor() { return direct ? null : target.texture; },
    configure(quality, potatoOutput, film = true, bright = 1) {
      brightness = bright;
      const profile = renderQuality(quality);
      filmed = film;
      // Without the film finish Medium keeps its cheapest route; High always resolves edges.
      const buffered = quality === 'high' || (film && profile.composite);
      const nextDirect = !buffered && (rc07 || potatoOutput !== 'offscreen');
      const releaseTarget = !direct && nextDirect;
      direct = nextDirect;
      const samples = Math.min(profile.samples, renderer.capabilities.maxSamples);
      if (rc07) rc07FastReflection.value = quality !== 'high';
      if (releaseTarget || target.samples !== samples) {
        target.dispose();
        target.samples = samples;
      }
    },
    warmScene(batch, view, scene) {
      const previous = renderer.getRenderTarget();
      try {
        renderer.setRenderTarget(direct ? null : target);
        renderer.compile(batch, view, scene);
      } finally {
        renderer.setRenderTarget(previous);
      }
    },
    // Draw meshes that are about to appear, clipped to one pixel. The graphics
    // driver builds its pipelines at the first draw, not when shaders link.
    rehearse(meshes, view, scene) {
      const previous = renderer.getRenderTarget(), children = scene.children;
      const before = meshes.map(({frustumCulled, visible}) => ({frustumCulled, visible})), batch = new T.Group();
      batch.children = meshes; // Borrowed for traversal, never reparented.
      const clip = direct ? null : target, test = renderer.getScissorTest(), box = renderer.getScissor(new T.Vector4());
      try {
        for (const mesh of meshes) Object.assign(mesh, {frustumCulled: false, visible: true});
        scene.children = [...children.filter(child => child.isLight), batch];
        if (clip) { clip.scissor.set(0, 0, 1, 1); clip.scissorTest = true; }
        else { renderer.setScissor(0, 0, 1, 1); renderer.setScissorTest(true); }
        renderer.setRenderTarget(clip);
        renderer.render(scene, view);
      } finally {
        scene.children = children;
        meshes.forEach((mesh, i) => Object.assign(mesh, before[i]));
        if (clip) { clip.scissor.set(0, 0, clip.width, clip.height); clip.scissorTest = false; }
        else { renderer.setScissor(box); renderer.setScissorTest(test); }
        renderer.setRenderTarget(previous);
      }
    },
    render(scene, view, exposure = 1, night = true) {
      const started = onPassTiming ? performance.now() : 0;
      useNightGrade(renderer, night);
      // The Hall Monitor sees in the dark a little better than his prey.
      exposure *= brightness * (!night ? 1 : material.uniforms.prey.value.x > 0 ? .86 : nightExposure);
      if (direct) {
        // Draw with the regular AgX and color space, without a composite.
        renderer.setRenderTarget(null);
        const previousExposure = renderer.toneMappingExposure;
        let sceneStarted, sceneFinished;
        try {
          renderer.toneMappingExposure = previousExposure * exposure;
          if (onPassTiming) sceneStarted = performance.now();
          renderer.render(scene, view);
          if (onPassTiming) sceneFinished = performance.now();
        } finally {
          renderer.toneMappingExposure = previousExposure;
        }
        if (onPassTiming) onPassTiming({prepareMs: sceneStarted - started,
          sceneMs: sceneFinished - sceneStarted, compositeMs: 0});
        return;
      }
      renderer.getDrawingBufferSize(size);
      if (size.x !== target.width || size.y !== target.height) target.setSize(size.x, size.y);
      material.uniforms.exposure.value = exposure;
      material.uniforms.film.value = filmed && night ? 1 : 0;
      material.uniforms.frame.value.set(size.x, size.y, (tick = (tick + 17.3) % 997));
      renderer.setRenderTarget(target);
      const sceneStarted = onPassTiming ? performance.now() : 0;
      renderer.render(scene, view);
      const sceneFinished = onPassTiming ? performance.now() : 0;
      renderer.setRenderTarget(null);
      renderer.render(screen, camera);
      if (onPassTiming) onPassTiming({prepareMs: sceneStarted - started,
        sceneMs: sceneFinished - sceneStarted, compositeMs: performance.now() - sceneFinished});
    },
  };
}
