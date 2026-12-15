import {renderQuality} from './render-quality.js';
import {corridorFade} from './corridor-lights.js';
import {rc07Lighting} from './school-field.js';
import {livingTapeProfile, livingTapeFunctions, livingTapeField, livingTapeFinish} from './living-tape.js';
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
    // Match the atlas encoder's nearest-plane bins. A panel can be several
    // centimetres off the nominal plane; a fixture on a different tile must
    // never extinguish this reflection even at the same X/Z.
    const panelFade = `
      uniform vec4 corridorFade[3];
      float panelLayer(float y) {
        return y <= 4.8 ? 0. : y <= 6.7 ? 1. : y <= 7.35 ? 2.
          : y <= 8.625 ? 3. : y <= 10.175 ? 4. : 5.;
      }
      float panelLit(vec2 hit, float layer, float blur, float sampleEnergy) {
        if (sampleEnergy <= 0. ||
            corridorFade[0].w + corridorFade[1].w + corridorFade[2].w <= 0.) return 1.;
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
        return 1. - dim;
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
        return sum / (taps == 2 ? 1.536 : 2.93) * (1. - smoothstep(${((floor.reach ?? 22) * .55).toFixed(1)}, ${floor.reach ?? 22}., travel));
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
        return footprint * panelLit(hit, tile.x + tile.y * 3., 0., footprint) * (1. - smoothstep(9., 19., travel));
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
  };
}

// Optional CPU-side render submission breakdown; does not wait for the GPU.
export function rc07ClaritySettings(quality, samples) {
  const weak = quality === 'low' || quality === 'adaptive' || quality === 'potato';
  return {fastReflection: weak, edgeAA: quality !== 'potato' && samples === 0};
}

export function createNightOutput(renderer, onPassTiming, rc07 = rc07Lighting) {
  const size = new T.Vector2();
  const tape = rc07Lighting ? livingTapeProfile() : null;
  const target = new T.WebGLRenderTarget(1, 1, {
    type: renderer.extensions.has('EXT_color_buffer_float') ? T.HalfFloatType : T.UnsignedByteType,
    samples: 0,
  });
  const depth = new T.DepthTexture(1, 1);
  const material = new T.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      sceneDepth: {value: depth}, depthCamera: {value: new T.Vector3()},
      image: {value: target.texture}, pixel: {value: new T.Vector2()},
      effect: {value: 1}, bloom: {value: rc07Lighting ? .04 : .2}, tick: {value: 0}, exposure: {value: 1},
      tracking: {value: new T.Vector2()},
    },
    vertexShader: `
      varying vec2 screenUv;
      void main() {
        screenUv = position.xy * .5 + .5;
        gl_Position = vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 screenUv;
      uniform sampler2D image;
      uniform vec2 pixel;
      uniform float effect;
      uniform float bloom;
      uniform float tick;
      uniform float exposure;
      uniform vec2 tracking; // affected scanline and remaining lock recovery

      ${rc07Lighting ? livingTapeFunctions : `
      vec3 lamp(vec2 offset) {
        vec3 sampleColor = texture2D(image, screenUv + offset * pixel).rgb;
        return min(sampleColor, vec3(5.)) * smoothstep(.84, 1.25, min(sampleColor.r, min(sampleColor.g, sampleColor.b)));
      }`}

      #ifdef EDGE_AA
        float aaLuma(vec3 color) {
          float x = dot(color, vec3(.2126, .7152, .0722));
          return x / (x + .16); // HDR lamps do not dominate the edge decision.
        }
        vec3 edgeAA(vec2 uv, vec3 center) {
          vec3 west = texture2D(image, uv - vec2(pixel.x, 0.)).rgb;
          vec3 east = texture2D(image, uv + vec2(pixel.x, 0.)).rgb;
          vec3 north = texture2D(image, uv + vec2(0., pixel.y)).rgb;
          vec3 south = texture2D(image, uv - vec2(0., pixel.y)).rgb;
          float c = aaLuma(center);
          float w = aaLuma(west), e = aaLuma(east), n = aaLuma(north), s = aaLuma(south);
          float gx = e - w, gy = n - s;
          float contrast = max(max(abs(w-c),abs(e-c)),max(abs(n-c),abs(s-c)));
          float gradient = max(abs(gx),abs(gy));
          // Keep flat areas, single-axis edges and narrow/cancelling detail sharp.
          if (contrast < .055 || gradient < .035 || min(abs(gx),abs(gy)) < gradient * .18) return center;
          vec2 tangent = vec2(-gy,gx) / gradient * pixel * .5;
          vec3 blend = .5 * (texture2D(image,uv-tangent).rgb + texture2D(image,uv+tangent).rgb);
          return mix(center, blend, .60 * smoothstep(.055,.145,contrast));
        }
      #endif
      #ifdef CONTACT
        uniform highp sampler2D sceneDepth;
        uniform vec3 depthCamera; // near, far, half-height at unit depth
        float distanceAt(vec2 uv) {
          float z = texture2D(sceneDepth,uv).x;
          return depthCamera.x*depthCamera.y / mix(depthCamera.y,depthCamera.x,z);
        }
        // Opposing horizons cancel on flat walls, even at grazing incidence.
        // Reject disocclusions: a chair cannot darken a wall metres behind it.
        float horizon(vec2 offset, float center, float span) {
          float dz = center-distanceAt(screenUv+offset*pixel);
          return dz * inversesqrt(span*span+dz*dz) * (1.-smoothstep(.13,.46,abs(dz)));
        }
        float pairOcclusion(vec2 axis, float radius, float center, float metres) {
          vec2 d = axis*radius;
          float a = horizon(d,center,radius*metres);
          float b = horizon(-d,center,radius*metres);
          return clamp(a+b-.095,0.,1.);
        }
        float contact() {
          float center = distanceAt(screenUv);
          float metres = 2.*depthCamera.z*pixel.y*center;
          float radius = clamp(.085/metres,2.,12.);
          float corners = pairOcclusion(vec2(1.,0.),radius,center,metres)
            + pairOcclusion(vec2(0.,1.),radius,center,metres)
            + pairOcclusion(vec2(.707),radius*.55,center,metres)
            + pairOcclusion(vec2(.707,-.707),radius*.55,center,metres);
          return 1.-corners*.155*(1.-smoothstep(9.,19.,center));
        }
      #endif
      void main() {
        // A short loss of horizontal sync near the missing subject. The lens
        // and HUD stay stable, and no previous frame or extra pass is needed.
        vec2 sourceUv = screenUv;
        float damage = 0., wobble = 0.;
        if (tracking.y > 0.) {
          float age = 1. - tracking.y;
          float line = screenUv.y - tracking.x + age * .135;
          float band = 1. - smoothstep(.002, .026, abs(line));
          float echo = 1. - smoothstep(.0, .006, abs(line - .046));
          damage = (band + .55 * echo) * tracking.y;
          float row = floor(screenUv.y * 480.);
          wobble = fract(sin(row * 7.13 + floor(age * 9.)) * 1347.) - .5;
          sourceUv.x += damage * (.0075 + .009 * wobble);
        }
        ${rc07Lighting ? livingTapeField : ''}
        vec3 color = texture2D(image, sourceUv).rgb;
        #ifdef EDGE_AA
          if (damage <= 0.) color = edgeAA(sourceUv,color);
        #endif
        #ifdef CONTACT
          color *= contact();
        #endif
        ${rc07Lighting ? 'gl_FragColor = vec4(color * exposure, 1.);' : `
        #ifdef SOFT_BLOOM
          vec3 halo = lamp(vec2(0., 4.)) + lamp(vec2(0., -4.)) + lamp(vec2(4., 0.)) + lamp(vec2(-4., 0.));
          halo += (lamp(vec2(5., 5.)) + lamp(vec2(-5., 5.)) + lamp(vec2(5., -5.)) + lamp(vec2(-5., -5.))) * .55;
          color += halo * bloom * .13;
        #endif
        float radius = length((screenUv - .5) * vec2(1., .86));
        // Muted grade in linear light: slight desaturation, blacks lifted toward brown-grey.
        float grey = dot(color, vec3(.2126, .7152, .0722));
        color = mix(color, vec3(grey), .1 * effect) + vec3(.004, .0035, .003) * effect;
        gl_FragColor = vec4(color * exposure * (1. - effect * .22 * smoothstep(.25, .66, radius)), 1.);`}
        #include <tonemapping_fragment>
        float grain = fract(sin(dot(gl_FragCoord.xy + tick, vec2(12.9898, 78.233))) * 43758.5453) - .5;
        #include <colorspace_fragment>
        if (damage > 0.) {
          float luma = dot(gl_FragColor.rgb, vec3(.299,.587,.114));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(luma), .76 * damage);
          gl_FragColor.rgb += damage * (.10 * grain + .09 * wobble);
        }
        ${rc07Lighting ? livingTapeFinish : 'gl_FragColor.rgb = clamp(gl_FragColor.rgb + grain * .016 * effect, 0., 1.);'}
      }`,
  });
  const screen = new T.Scene();
  screen.add(new T.Mesh(new T.PlaneGeometry(2, 2), material));
  const camera = new T.Camera();
  const tracking = material.uniforms.tracking.value;
  let direct = false;
  return {
    get sceneColor() { return direct ? null : target.texture; },
    loseTracking(line) {
      if (material.uniforms.effect.value) tracking.set(line, 1);
    },
    advanceTracking(seconds, cancel = false) {
      if (tracking.y <= 0) return false;
      tracking.y = cancel ? 0 : Math.max(0, tracking.y - seconds / .36);
      return true; // redraw the clean frame even when the player stands still
    },
    configure(quality, effects, potatoOutput) {
      const profile = renderQuality(quality);
      const nextDirect = profile.direct && potatoOutput !== 'offscreen';
      const releaseTarget = !direct && nextDirect;
      direct = nextDirect;
      // Solo reuses the old bloom budget for the menu's six optical taps.
      // Low/adaptive and non-HDR devices stay on the single-sample Lite path.
      const bloom = effects && profile.bloom && target.texture.type === T.HalfFloatType && tape?.preset !== 'lite';
      const contact = quality === 'medium' || quality === 'high';
      const changeDepth = contact !== Boolean(target.depthTexture);
      const samples = Math.min(profile.samples, renderer.capabilities.maxSamples);
      const clarity = rc07 && rc07ClaritySettings(quality, samples);
      if (rc07) rc07FastReflection.value = clarity.fastReflection;
      const aa = Boolean(clarity?.edgeAA);
      if (bloom !== Boolean(material.defines.SOFT_BLOOM) || changeDepth || aa !== Boolean(material.defines.EDGE_AA)) {
        material.defines = {...(bloom ? {SOFT_BLOOM:1} : {}), ...(contact ? {CONTACT:1} : {}), ...(aa ? {EDGE_AA:1} : {})};
        material.needsUpdate = true;
      }
      if (releaseTarget || target.samples !== samples || changeDepth) {
        target.dispose();
        target.depthTexture = contact ? depth : null;
        target.samples = samples;
      }
      material.uniforms.effect.value = effects && !profile.direct ? 1 : 0;
      if (!material.uniforms.effect.value) tracking.y = 0;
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
    render(scene, view, exposure = 1, reducedMotion = false) {
      const started = onPassTiming ? performance.now() : 0;
      if (direct) {
        // Draw with the regular AgX and color space, but omit the HDR/VHS pass.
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
      if (size.x !== target.width || size.y !== target.height) {
        target.setSize(size.x, size.y);
        material.uniforms.pixel.value.set(1 / size.x, 1 / size.y);
      }
      if (target.depthTexture) material.uniforms.depthCamera.value.set(view.near,view.far,1/view.projectionMatrix.elements[5]);
      material.uniforms.tick.value = tape
        ? reducedMotion || tape.reduced || !material.uniforms.effect.value ? 0 : (performance.now() / 1000) % 8192
        : Math.floor(performance.now() / 110) % 31;
      material.uniforms.exposure.value = exposure;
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
