// The packed jacket, shirt and tie share several bevel faces. Draw a continuous
// uniform pattern in the authored rest pose, before the skin deforms it.
const uniform = `
  vec3 p = pupilRest;
  float x = abs(p.x);
  if (p.z < -.078 && x < .17 && p.y > 1.0 && p.y < 1.505) {
    float aa = max(fwidth(p.x),.0007);
    float h = 1.49 - p.y;
    float front = 1. - smoothstep(.155,.181,x);
    vec3 cloth = uniformDye * (1.-.16*smoothstep(.095,.17,x));
    // Welt pockets, dart and two brass snaps under the closing lapels.
    cloth *= 1. - .29*(1.-smoothstep(.001,.001+aa,abs(x-.006)));
    vec2 pocket = vec2(abs(x-.106), abs(h-.337-.16*x));
    cloth *= 1.-.44*(1.-smoothstep(0.,aa,max(pocket.x-.05,pocket.y-.005)));
    float stud = min(length(vec2(p.x-.005,h-.32)),length(vec2(p.x-.005,h-.417)));
    cloth = mix(cloth,vec3(.22,.19,.13),1.-smoothstep(.006,.006+aa,stud));
    float lapelEdge = x + h*.43;
    float notch = max(h-.083,.094-x);
    float lapel = 1.-smoothstep(.148,.148+aa,lapelEdge);
    lapel *= smoothstep(-aa,.002,notch);
    cloth = mix(cloth,uniformDye*1.45,lapel);
    cloth *= .68+.32*smoothstep(.0,.005+aa,abs(lapelEdge-.148));
    float collar = 1.-smoothstep(.080,.080+aa,x+h*.32);
    vec3 shirt = vec3(.78,.84,.89) * (.76+.24*smoothstep(0.,.11,h));
    float necktie = 1.-smoothstep(.012,.012+aa,x-h*.037);
    float knot = 1.-smoothstep(.021,.021+aa,x+abs(h-.045)*.54);
    vec3 silk = vec3(.285,.028,.056);
    float stripe = abs(fract((h+p.x*.65)/.059)-.5);
    silk += vec3(.25,.19,.10)*(1.-smoothstep(.03,.03+aa*12.,stripe));
    shirt = mix(shirt,silk,max(necktie,knot)*smoothstep(.004,.017,h));
    shirt *= .79+.21*smoothstep(.0,.004+aa,abs(h-.108+1.34*x));
    cloth = mix(cloth,shirt,collar);
    // Enamel pin with the same half-open door motif as the menu.
    vec2 badge = vec2(p.x+.11,p.y-1.36);
    float rim = max(abs(badge.x),abs(badge.y)*1.12);
    vec3 pin = mix(vec3(.03,.12,.13),vec3(.71,.54,.24),smoothstep(.019,.022,rim));
    float door = max(abs(badge.x)-.007,abs(badge.y)-.012-badge.x*.23);
    pin = mix(pin,vec3(.92,.79,.43),1.-smoothstep(0.,aa,door));
    cloth = mix(cloth,pin,1.-smoothstep(.024,.024+aa,rim));
    diffuseColor.rgb = mix(diffuseColor.rgb,cloth,front);
  }`;
const face = `
  vec3 p = pupilRest;
  if (p.y > 1.53 && p.z < -.045) {
    vec2 uv = vec2(abs(p.x),p.y-1.645);
    float aa = max(.00075,fwidth(p.y));
    float brow = max(abs(uv.y-.019+.34*abs(uv.x-.034))-.0018,abs(uv.x-.034)-.017);
    float mouth = max(abs(uv.y+.066-uv.x*.05)-.0013,uv.x-.018);
    vec2 orbit = (uv-vec2(.034,.0))*vec2(1.,1.35);
    float socket = 1.-smoothstep(.007,.025,length(orbit));
    float cheek = 1.-smoothstep(.008,.033,length(uv-vec2(.048,-.033)));
    diffuseColor.rgb *= vec3(1.,1.-.14*cheek,1.-.11*cheek) * (1.-socket*.26);
    diffuseColor.rgb *= .77+.23*smoothstep(1.548,1.596,p.y);
    diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.043,.023,.019),1.-smoothstep(0.,aa,brow));
    diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.155,.051,.039),1.-smoothstep(0.,aa,mouth));
  }`;
const hair = `
  vec3 p = pupilRest;
  if (p.z<-.082 && abs(p.y-1.645)<.012) {
    float glint = length(vec2(abs(p.x)-.031,p.y-1.648));
    diffuseColor.rgb += vec3(.42,.41,.37)*(1.-smoothstep(.0009,.0026+fwidth(p.x),glint));
  } else diffuseColor.rgb *= .78+.34*smoothstep(1.61,1.75,p.y);`;

export function finishStudent(material, matrix, dye) {
  const name = material.name;
  const pattern = name === 'skin' ? face : name === 'hair' ? hair :
    ['shirt','tie','jacket','badge'].includes(name) ? uniform : '';
  const key = material.customProgramCacheKey, compile = material.onBeforeCompile;
  material.customProgramCacheKey = () => key.call(material) + '-pupil-' + name;
  material.roughness = name === 'shoes' ? .34 : name === 'hair' ? .58 : .82;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material,shader,renderer);
    if (pattern) {
      shader.uniforms.pupilBind = {value:matrix};
      shader.uniforms.uniformDye = {value:dye};
      shader.vertexShader = 'varying vec3 pupilRest; uniform mat4 pupilBind;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\n pupilRest = (pupilBind * vec4(position,1.)).xyz;');
      shader.fragmentShader = 'varying vec3 pupilRest; uniform vec3 uniformDye;\n'+shader.fragmentShader.replace(
        '#include <color_fragment>', '#include <color_fragment>\n{'+pattern+'\n}');
    }
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n totalEmissiveRadiance = diffuseColor.rgb * .16 + .005;');
  };
}
