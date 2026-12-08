import * as T from 'three';

// Fixture footprints come from the emissive meshes in the Blender map. A reflected ray
// samples the corresponding ceiling plane. The softened channel is for the floor finish.
export function reflectCeilingPanels(material, atlas, glass) {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey;
  material.customProgramCacheKey = () => key.call(material) + (glass ? '-panel-glass' : '-panel-floor');
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.uniforms.panelAtlas = {value: atlas};
    shader.vertexShader = 'varying vec3 panelWorld;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      vec4 panelPosition = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        panelPosition = instanceMatrix * panelPosition;
      #endif
      panelWorld = (modelMatrix * panelPosition).xyz;
      #include <project_vertex>`);
    shader.fragmentShader = `
      uniform sampler2D panelAtlas;
      varying vec3 panelWorld;
      float ceilingPanel(vec3 ray, float height, vec2 tile) {
        if (ray.y < .025 || height < panelWorld.y) return 0.;
        float travel = (height - panelWorld.y) / ray.y;
        if (travel > 19.) return 0.;
        vec2 uv = ((panelWorld + ray * travel).xz - vec2(4., 0.)) / vec2(128., 96.);
        if (any(lessThanEqual(uv, vec2(0.))) || any(greaterThanEqual(uv, vec2(1.)))) return 0.;
        vec2 fixture = texture2D(panelAtlas, (uv + tile) / vec2(3., 2.)).rg;
        return ${glass ? 'fixture.r' : 'fixture.g'} * (1. - smoothstep(9., 19., travel));
      }
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 reflectNormal = inverseTransformDirection(normal, viewMatrix);
      vec3 incidence = normalize(panelWorld - cameraPosition);
      vec3 reflected = reflect(incidence, reflectNormal);
      float panel = 0.;
      if (panelWorld.y < 2.95) {
        panel = ceilingPanel(reflected, 3., vec2(0.,0.));
      } else if (panelWorld.y < 7.25) {
        panel = max(ceilingPanel(reflected, 6.6, vec2(1.,0.)), ceilingPanel(reflected, 6.8, vec2(2.,0.)));
        panel = max(panel, ceilingPanel(reflected, 7.9, vec2(0.,1.)));
        panel = max(panel, ceilingPanel(reflected, 9.35, vec2(1.,1.)));
      } else {
        panel = max(ceilingPanel(reflected, 9.35, vec2(1.,1.)), ceilingPanel(reflected, 11., vec2(2.,1.)));
      }
      float grazing = pow(1. - abs(dot(incidence, reflectNormal)), 3.);
      ${glass ? 'diffuseColor.a = clamp(diffuseColor.a + panel * (.16 + grazing * .2), 0., .75);' : ''}
      outgoingLight += vec3(1., .97, .93) * panel * ${glass ? '(0.22 + grazing * .2)' : '(0.027 + grazing * .13)'};
      #include <opaque_fragment>`);
  };
}

export function createNightOutput(renderer) {
  const size = new T.Vector2();
  const target = new T.WebGLRenderTarget(1, 1, {
    type: renderer.extensions.has('EXT_color_buffer_float') ? T.HalfFloatType : T.UnsignedByteType,
    samples: 0,
  });
  const material = new T.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      image: {value: target.texture}, pixel: {value: new T.Vector2()},
      effect: {value: 1}, bloom: {value: .2}, tick: {value: 0},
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

      vec3 lamp(vec2 offset) {
        vec3 sampleColor = texture2D(image, screenUv + offset * pixel).rgb;
        return min(sampleColor, vec3(5.)) * smoothstep(.84, 1.25, min(sampleColor.r, min(sampleColor.g, sampleColor.b)));
      }

      void main() {
        vec3 color = texture2D(image, screenUv).rgb;
        #ifdef SOFT_BLOOM
          vec3 halo = lamp(vec2(0., 4.)) + lamp(vec2(0., -4.)) + lamp(vec2(4., 0.)) + lamp(vec2(-4., 0.));
          halo += (lamp(vec2(5., 5.)) + lamp(vec2(-5., 5.)) + lamp(vec2(5., -5.)) + lamp(vec2(-5., -5.))) * .55;
          color += halo * bloom * .13;
        #endif
        float radius = length((screenUv - .5) * vec2(1., .86));
        // Muted grade in linear light: slight desaturation, blacks lifted toward brown-grey.
        float grey = dot(color, vec3(.2126, .7152, .0722));
        color = mix(color, vec3(grey), .1 * effect) + vec3(.004, .0035, .003) * effect;
        gl_FragColor = vec4(color * (1. - effect * .22 * smoothstep(.25, .66, radius)), 1.);
        #include <tonemapping_fragment>
        float grain = fract(sin(dot(gl_FragCoord.xy + tick, vec2(12.9898, 78.233))) * 43758.5453) - .5;
        #include <colorspace_fragment>
        gl_FragColor.rgb = clamp(gl_FragColor.rgb + grain * .016 * effect, 0., 1.);
      }`,
  });
  const screen = new T.Scene();
  screen.add(new T.Mesh(new T.PlaneGeometry(2, 2), material));
  const camera = new T.Camera();
  return {
    configure(quality, effects) {
      const bloom = effects && quality !== 'low' && target.texture.type === T.HalfFloatType;
      if (bloom !== Boolean(material.defines.SOFT_BLOOM)) {
        material.defines = bloom ? {SOFT_BLOOM: 1} : {};
        material.needsUpdate = true;
      }
      const samples = quality === 'high' ? Math.min(2, renderer.capabilities.maxSamples) : 0;
      if (target.samples !== samples) {
        target.samples = samples;
        target.dispose();
      }
      material.uniforms.effect.value = effects ? 1 : 0;
    },
    render(scene, view) {
      renderer.getDrawingBufferSize(size);
      if (size.x !== target.width || size.y !== target.height) {
        target.setSize(size.x, size.y);
        material.uniforms.pixel.value.set(1 / size.x, 1 / size.y);
      }
      material.uniforms.tick.value = Math.floor(performance.now() / 110) % 31;
      renderer.setRenderTarget(target);
      renderer.render(scene, view);
      renderer.setRenderTarget(null);
      renderer.render(screen, camera);
    },
  };
}
