import {DataTexture,NearestFilter,RGBAFormat} from 'three';
import {corridorStaticSize as size,corridorStaticRange as range,lockerStaticSources} from './corridor-static-probe-params.js';
export async function fetchLockerDepth() {
  const res = await fetch('locker-static-depth-v1.bin');
  if (!res.ok) throw new Error('Locker corridor depth unavailable');
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length !== size*size*4) throw new Error('Invalid locker corridor depth dimensions');
  const depth = new DataTexture(bytes, size, size, RGBAFormat);
  depth.minFilter = depth.magFilter = NearestFilter;
  depth.needsUpdate = true;
  return depth;
}
export const lockerStaticGLSL = `
  uniform sampler2D llLockerDepth;
  uniform vec3 llLockerPower;
  const vec2 llLockerAxis = vec2(.70710678,.70710678);
  const vec2 llLockerCross = vec2(-.70710678,.70710678);
  float llLockerMask(vec3 p) {
    float w = dot(p.xz,llLockerAxis);
    float s = dot(p.xz,llLockerCross);
    return smoothstep(87.85,89.55,w)*(1.-smoothstep(97.4,99.0,w))
      * (1.-smoothstep(1.80,2.03,abs(s+31.75)))
      * smoothstep(3.48,3.59,p.y)*(1.-smoothstep(6.59,6.72,p.y));
  }
  float llLockerLamp(vec3 p,vec3 n,vec3 lamp,float power,vec3 chan) {
    if (power <= .001) return 0.;
    vec3 l = lamp - p;
    float d2 = dot(l,l);
    float d = sqrt(d2);
    float face = max(0.,dot(n,l/max(.01,d)));
    float v = 0.;
    if (l.y>.025 && face>.001) {
      vec2 slopes = l.xz/-l.y;
      vec2 uv = slopes/2.3 + .5;
      if (all(greaterThan(uv,vec2(.009))) && all(lessThan(uv,vec2(.991)))) {
        vec2 t = vec2(${(.56/size).toFixed(8)});
        float depth = d - mix(.15,.059,face);
        float vis = .5*step(depth,dot(texture2D(llLockerDepth,uv+t).rgb,chan)*${range.toFixed(1)})
                  + .5*step(depth,dot(texture2D(llLockerDepth,uv-t).rgb,chan)*${range.toFixed(1)});
        float feather = 1.-smoothstep(.90,1.13,max(abs(slopes.x),abs(slopes.y)));
        v = vis * face * feather * (1.-smoothstep(.32,1.44,length(slopes))) / max(3.,d2);
      }
    }
    // A soft floor return under this fixture. Use the real inward-facing
    // wall normal; it does not wash over horizontal ceilings or the floor.
    // Limited to this connected, surveyed locker corridor and weighted by
    // the same lamp fade, not a global lift or a replacement GI solution.
    vec3 toBounce = vec3(l.x,3.77-p.y,l.z);
    float bounceFacing = max(0.,dot(normalize(toBounce+vec3(0.,.0001,0.)),n));
    float vert = 1.-abs(n.y);
    float travel = dot(l.xz,llLockerAxis);
    float bounce = .123*vert*bounceFacing/(1.+.27*travel*travel+.35*(p.y-3.65)*(p.y-3.65));
    return power*(v+bounce);
  }
  vec3 llLockerIrradiance(vec3 p,vec3 n) {
    float e = 0.;
    ${lockerStaticSources.map((v,i)=>`e+=llLockerLamp(p,n,vec3(${v.map(x=>x.toFixed(3)).join(',')}),llLockerPower[${i}],vec3(${[0,1,2].map(j=>j===i?'1.':'0.').join(',')}));`).join('\n')}
    return vec3(1.,.978,.946)*e;
  }
`;
