import * as T from 'three';

// The look of the title film for every night mode, on both picture routes: Low
// draws straight to the screen, the others through a last pass, and both end in
// this one function. Shadows sink and lose colour, the lamps keep their light.
export const nightExposure = .72;

export const nightGrade = `
  vec3 CustomToneMapping(vec3 color) {
    color = AgXToneMapping(color);
    float light = dot(color, vec3(.2126, .7152, .0722));
    float lit = smoothstep(.0, .13, light);
    color = mix(vec3(light), color, mix(.66, .86, lit));
    return color * mix(vec3(.55, .585, .50), vec3(1., 1., .965), lit);
  }`;

const plain = /vec3 CustomToneMapping\(\s*vec3 color\s*\)\s*\{\s*return color;\s*\}/;

export function installNightGrade(renderer) {
  const chunk = T.ShaderChunk.tonemapping_pars_fragment;
  if (plain.test(chunk)) T.ShaderChunk.tonemapping_pars_fragment = chunk.replace(plain, nightGrade);
  renderer.toneMapping = T.CustomToneMapping;
}

// School Chaos is a daytime mode and keeps the plain picture.
export function useNightGrade(renderer, night) {
  const wanted = night ? T.CustomToneMapping : T.AgXToneMapping;
  if (renderer.toneMapping !== wanted) renderer.toneMapping = wanted;
}

// Eyes get used to a shut locker in two seconds; the corridor dazzles for a
// moment when its door opens again.
export function createDarkSight(most = 2.4) {
  let used = 0, shut = false;
  return {
    // Under a desk the eye is just as near to things, but it looks out into the room.
    update(dt, near, dark = near) {
      shut = near;
      const goal = dark ? 1 : 0;
      if (used === goal) return false;
      used = dark ? Math.min(1, used + dt / 2) : Math.max(0, used - dt / .45);
      return true;
    },
    exposure(night = true) { return (shut ? .77 : 1) * (night ? 1 + (most - 1) * used * used * (3 - 2 * used) : 1); },
  };
}
