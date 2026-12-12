import {DataTexture, NearestFilter, RGFormat} from 'three';
import {corridorStaticSize as size,corridorStaticRange as range,corridorStaticSources as sources,corridorStaticSlope as slope} from './corridor-static-probe-params.js';

export async function fetchCorridorDepth() {
  const data = await fetch('corridor-static-depth-v1.bin');
  if (!data.ok) throw new Error('Corridor depth unavailable');
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (bytes.length !== size*size*2) throw new Error('Invalid corridor depth dimensions');
  const texture = new DataTexture(bytes,size,size,RGFormat);
  texture.minFilter = texture.magFilter = NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

const vectors = sources.map(p => 'vec3('+p.map(x=>x.toFixed(3)).join(',')+')');
export const corridorStaticGLSL = `
  uniform sampler2D llCorridorDepth;
  uniform vec2 llCorridorPower;
  float llDepth(vec2 pos,float channel) {
    vec2 d = texture2D(llCorridorDepth,pos).rg;
    return mix(d.r,d.g,channel)*${range.toFixed(1)};
  }
  float llStaticVisibility(vec2 uv, float distanceToLamp,float facing,float channel) {
    float bias = mix(.14,.058,clamp(facing,0.,1.));
    const vec2 t = vec2(${(.64/size).toFixed(8)});
    float f = distanceToLamp-bias;
    return .25 * (step(f,llDepth(uv+t,channel))+
      step(f,llDepth(uv-t,channel))+
      step(f,llDepth(uv+vec2(t.x,-t.y),channel))+
      step(f,llDepth(uv+vec2(-t.x,t.y),channel)));
  }
  float llCorridorBeam(vec3 p,vec3 n,vec3 source,float power,float channel) {
    vec3 toLight = source-p;
    if (power <= .001 || toLight.y < .025) return 0.;
    vec2 slope = toLight.xz / -toLight.y;
    vec2 uv = slope / ${(slope*2).toFixed(2)} + .5;
    if (any(lessThanEqual(uv,vec2(.0105))) || any(greaterThanEqual(uv,vec2(.9895)))) return 0.;
    float distanceSq = dot(toLight,toLight);
    float l = sqrt(distanceSq);
    float facing = clamp(dot(n,toLight/l),0.,1.);
    float spread = 1.-smoothstep(.30,1.04,length(slope));
    float reach = 1.-smoothstep(4.5,7.7,l);
    if (facing*spread*reach < .001) return 0.;
    return power * facing*spread*reach * llStaticVisibility(uv,l,facing,channel)
      / max(1.8,distanceSq);
  }
  vec3 llCorridorIrradiance(vec3 p,vec3 n) {
    float primary = llCorridorBeam(p,n,${vectors[0]},llCorridorPower.x,0.);
    float next = llCorridorBeam(p,n,${vectors[1]},llCorridorPower.y,1.);
    return vec3(1.0,.973,.927)*(primary + next);
  }
`;
