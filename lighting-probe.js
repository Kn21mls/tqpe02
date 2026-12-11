// Local-only reversible lighting comparison, pinned to the surveyed packed school.
export const lightingProbeMap = 'd61c2ff1fe8ce791fad3e165a74e39bf0a0a3c1cb1df8f81c4e3c0f63e8d0e66';
export const lightingPresets = Object.freeze({
  baseline:Object.freeze([1,1,1]),
  fluorescent:Object.freeze([.80,.95,1.16]),
  tungsten:Object.freeze([1.23,1.06,.79]),
});
export const lightingViews = Object.freeze({
  corridor:Object.freeze({position:[71.35,5.19,30.45],target:[70.6,4.75,40.6]}),
  classroom:Object.freeze({position:[82,5.18,33],target:[81.05,4.8,26]}),
});
export function lightingProbeRequest(host,search) {
  if (!['localhost','127.0.0.1','[::1]'].includes(host)) return null;
  const name=new URLSearchParams(search).get('lightingProbe');
  return Object.hasOwn(lightingPresets,name) ? name : null;
}
export function useLightingProbe(request,digest,solo,multiplayer) {
  return !!request && digest===lightingProbeMap && solo===true && !multiplayer;
}
export function lightingProbeShader(shader,grade) {
  shader.uniforms.schoolMoodGrade=grade;
  shader.fragmentShader=`uniform vec3 schoolMoodGrade;
    vec3 schoolMood(vec3 position) {
      // Feather only within the corridor/doorway and adjoining room, never the void/other floors.
      vec3 lo = smoothstep(vec3(68.6,3.55,23.0), vec3(69.7,3.86,24.1), position);
      vec3 hi = 1.0-smoothstep(vec3(73.6,6.53,37.2), vec3(74.8,7.25,39.0), position);
      float corridor = lo.x*lo.y*lo.z*hi.x*hi.y*hi.z;
      vec3 roomLo = smoothstep(vec3(77.0,3.55,23.8), vec3(78.1,3.86,24.8), position);
      vec3 roomHi = 1.0-smoothstep(vec3(84.0,6.53,33.6), vec3(85.0,7.25,34.45), position);
      float classroom = roomLo.x*roomLo.y*roomLo.z*roomHi.x*roomHi.y*roomHi.z;
      float mask = max(corridor,classroom);
      return mix(vec3(1.0),schoolMoodGrade,mask);
    }
    `+shader.fragmentShader;
}
