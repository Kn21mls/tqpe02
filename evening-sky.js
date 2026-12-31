import {BackSide, Mesh, ShaderMaterial, SphereGeometry} from 'three';

// The sky over a school that lets people out: the last blue of the evening, a
// little lighter along the roofs. Drawn after the building, so it only costs the
// pixels it shows. Older maps have no roof line and keep the plain backdrop.
export const openAir = {value: 0};

// The light along the roofs. Where the sun went down there is still a trace of
// it. What stands far away in the street sinks into the same light.
export const horizonLight = `
  const vec3 horizon = vec3(.074, .092, .126);
  vec3 afterglow(vec3 way) {
    float west = max(0., dot(normalize(way.xz + 1e-4), vec2(-.86, .51)));
    return vec3(.150, .078, .034) * west * west;
  }`;

export function createEveningSky() {
  const sky = new Mesh(new SphereGeometry(1, 24, 16), new ShaderMaterial({
    side: BackSide, depthWrite: false, uniforms: {openAir},
    vertexShader: `
      uniform float openAir;
      varying vec3 way;
      void main() {
        way = position;
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position * 100., 1.);
        gl_Position.z = gl_Position.w * .999999;
        if (openAir < .5) gl_Position = vec4(2., 2., 2., 1.);
      }`,
    fragmentShader: `
      varying vec3 way;
      ${horizonLight}
      void main() {
        vec3 d = normalize(way);
        float up = max(d.y, 0.);
        vec3 light = mix(horizon, vec3(.0120, .0215, .0470), 1. - exp2(-4.6 * up)) + afterglow(d) * exp2(-10. * up);
        // A finer step than eight bits, or the wide gradient shows bands.
        light += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) * .0016;
        gl_FragColor = vec4(light, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  sky.name = 'evening sky';
  sky.frustumCulled = false;
  sky.renderOrder = 10;
  sky.raycast = () => {};
  return sky;
}
