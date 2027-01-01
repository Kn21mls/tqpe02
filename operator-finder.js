import * as T from 'three';
import {finderProfile,phone} from './operator-device.js';

// The overlay is transparent ink on the glass. Scene colour always comes from
// the GPU, never a DOM capture or pixel readback.
function instruments() {
  const canvas=document.createElement('canvas');
  canvas.width=800; canvas.height=400;
  const c=canvas.getContext('2d');
  const texture=new T.CanvasTexture(canvas);
  texture.minFilter=T.LinearFilter;
  texture.generateMipmaps=false;
  let previous;
  return {texture, draw(state) {
    const elapsed=Math.floor((state.recording?.elapsed ?? 0)/1000);
    const rec=!!state.recording;
    const key=[elapsed,rec,state.takeCount,state.framed,state.locked].join('/');
    if(key===previous) return;
    previous=key;
    c.clearRect(0,0,800,400);
    const num=n=>String(n).padStart(2,'0');
    const white='#fffde9', red='#ff5446', gold='#ffdd85';
    c.font='bold 30px monospace';
    c.shadowColor='#070909';
    c.shadowBlur=5;
    c.shadowOffsetY=2;
    c.fillStyle=rec ? red : white;
    c.fillText(rec ? '● REC' : 'STBY',34,51);
    c.fillStyle=white;
    c.fillText('0:00:'+num(elapsed),636,51);
    c.font='bold 24px monospace';
    c.fillText('SP   VHS-C',34,371);
    c.fillText('TAPE  '+num(Math.min(phone.maxClips,state.takeCount+1)),640,371);
    // Analog safe-area marks. No second shutter painted over the live image.
    c.lineWidth=3;
    c.strokeStyle=state.framed ? gold : white;
    const d=state.framed ? 44 : 65;
    for(const x of [-1,1]) for(const y of [-1,1]){
      c.beginPath(); c.moveTo(400+x*(d-18),200+y*d*.65);
      c.lineTo(400+x*d,200+y*d*.65); c.lineTo(400+x*d,200+y*(d*.65-15)); c.stroke();
    }
    if (state.locked) c.fillText('AF',385,263);
    if (rec) {
      c.fillStyle=elapsed>phone.clipMs/1000-5 ? red : white;
      const span=210;
      c.fillRect(295,362,span*Math.max(0,1-elapsed*1000/phone.clipMs),4);
    }
    texture.needsUpdate=true;
  }};
}

export function createFinder() {
  const ink=instruments();
  const target=new T.WebGLRenderTarget(320,160,{depthBuffer:true});
  const lens=new T.PerspectiveCamera(phone.verticalFov,phone.aspect,.05,350);
  const size=new T.Vector2(), corner=new T.Vector2();
  // Most frames are a crop of the existing school render. Only a narrow
  // viewport or low player FOV requires a separate optical perspective.
  const crop=new T.Scene(), quad=new T.Camera();
  const sampler=new T.ShaderMaterial({
    uniforms:{source:{value:null},scale:{value:new T.Vector2()},encoded:{value:false}},
    vertexShader:'varying vec2 st; void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`varying vec2 st; uniform sampler2D source; uniform vec2 scale; uniform bool encoded;
      void main(){
        vec3 rgb=texture2D(source,.5+(st-.5)*scale).rgb;
        gl_FragColor=vec4(encoded ? pow(rgb,vec3(2.2)) : rgb,1.);
      }`,
    depthTest:false,depthWrite:false,
  });
  const plane=new T.PlaneGeometry(2,2);
  crop.add(new T.Mesh(plane,sampler));
  const panel=new T.ShaderMaterial({
    uniforms:{feed:{value:target.texture},hud:{value:ink.texture},gain:{value:1}},
    vertexShader:`varying vec2 st;
      void main(){st=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 st; uniform sampler2D feed,hud; uniform float gain;
      void main(){
        vec3 rgb=texture2D(feed,st).rgb;
        vec3 meter=texture2D(feed,vec2(.5,.48)).rgb + texture2D(feed,vec2(.33,.62)).rgb
          + texture2D(feed,vec2(.67,.38)).rgb;
        float light=dot(meter,vec3(.071,.238,.024));
        float exposure=clamp(1.50-.75*light,.94,1.42)*gain;
        vec2 delta=st-.5;
        float line=.974+.026*cos(st.y*960.);
        rgb=mix(rgb,vec3(dot(rgb,vec3(.30,.59,.11))),.13);
        rgb*=exposure*line*(1.-.43*dot(delta,delta));
        vec4 marks=texture2D(hud,st);
        gl_FragColor=vec4(mix(rgb+.004+max(0.,st.y-.58)*.016,pow(marks.rgb,vec3(2.2)),marks.a),1.);
        #include <colorspace_fragment>
      }`,
  });
  let copied, previous=-Infinity, previousWidth=0, frames=0, fallbackFrames=0, path=null;
  return {
    panel,
    get frames() { return frames; },
    get fallbackFrames() { return fallbackFrames; },
    get path() { return path; },
    refresh(renderer,scene,view,source,settings) {
      const {quality,touch,slow,close,time,state}=settings;
      const {width,fps}=finderProfile(quality,touch,slow,close);
      ink.draw(state);
      const ratio=Math.tan(T.MathUtils.degToRad(phone.verticalFov/2))/Math.tan(T.MathUtils.degToRad(view.getEffectiveFOV()/2));
      const sx=ratio*phone.aspect/view.aspect;
      const canCrop = sx <= 1 && ratio <= 1;
      // Narrow FOVs/portrait need a second school pass, so bound cadence
      // separately from the cheap crop, particularly on phones and Potato.
      const cadence = canCrop ? fps : Math.min(fps, touch || quality === 'potato' ? 8 : 12);
      if(time-previous<1000/cadence && previousWidth===width) return;
      previous=time;
      previousWidth=width;
      target.setSize(width,width/phone.aspect);
      const old=renderer.getRenderTarget(), shadows=renderer.shadowMap.autoUpdate;
      const autoClear = renderer.autoClear;
      try {
        renderer.autoClear = true;
        if(canCrop){
          if(!source){
            renderer.getDrawingBufferSize(size);
            const w = Math.max(1, Math.round(size.x*sx)), h = Math.max(1, Math.round(size.y*ratio));
            if(copied?.image.width!==w || copied.image.height!==h) {
              copied?.dispose();
              copied=new T.FramebufferTexture(w,h);
              copied.magFilter=copied.minFilter=T.LinearFilter;
            }
            corner.set(Math.floor((size.x-w)/2),Math.floor((size.y-h)/2));
            renderer.copyFramebufferToTexture(copied,corner);
          }
          path=source ? 'offscreen-crop' : 'direct-crop';
          sampler.uniforms.encoded.value=!source;
          sampler.uniforms.source.value=source ?? copied;
          sampler.uniforms.scale.value.set(source ? sx : 1,source ? ratio : 1);
          panel.uniforms.gain.value=source ? renderer.toneMappingExposure : 1;
          renderer.setRenderTarget(target);
          renderer.render(crop,quad);
        }else{
          lens.position.copy(view.position);
          lens.quaternion.copy(view.quaternion);
          lens.near=view.near; lens.far=view.far;
          lens.updateProjectionMatrix();
          renderer.shadowMap.autoUpdate=false;
          panel.uniforms.gain.value=renderer.toneMappingExposure;
          renderer.setRenderTarget(target);
          renderer.render(scene,lens);
          path='optical-fallback';
          fallbackFrames++;
        }
        frames++;
      } finally {
        renderer.autoClear=autoClear;
        renderer.shadowMap.autoUpdate=shadows;
        renderer.setRenderTarget(old);
      }
    },
    sleep(){previous=-Infinity;},
    dispose(){copied?.dispose(); target.dispose(); ink.texture.dispose(); sampler.dispose(); plane.dispose(); panel.dispose();},
  };
}
