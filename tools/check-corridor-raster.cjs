// Real-school raster acceptance for O2-40, pinned to the shipped map.
// Build and serve dist on loopback, then: node tools/check-corridor-raster.cjs
// Set NIS_TEST_ORIGIN for another loopback port and CHROMIUM_EXECUTABLE for an
// installed Chromium (otherwise uses Playwright's managed browser).
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const origin=new URL(process.env.NIS_TEST_ORIGIN||'http://127.0.0.1:4715');
 assert.ok(['localhost','127.0.0.1'].includes(origin.hostname),'Requires the loopback review helper');
 const expectedMap='d61c2ff1fe8ce791fad3e165a74e39bf0a0a3c1cb1df8f81c4e3c0f63e8d0e66';
 const manifestResponse=await fetch(new URL('/school-map.json',origin));
 assert.ok(manifestResponse.ok,'Build and serve the school before running this check');
 assert.equal((await manifestResponse.json()).geometry.sha256,expectedMap,'Re-survey the corridor for a new map');
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:480,height:320}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(/THREE.WebGLProgram|Shader Error/.test(m.text()))errors.push(m.text());});
  await page.route('https://fonts.googleapis.com/**',r=>r.abort());
  await page.addInitScript(()=>{
   localStorage.setItem('tapeSettings',JSON.stringify({quality:'low',effects:false}));
   const gl=WebGL2RenderingContext.prototype, locations=new WeakSet();
   window.corridorUploads=[];
   const get=gl.getUniformLocation, send=gl.uniform4fv;
   gl.getUniformLocation=function(program,name){
    const location=get.apply(this,arguments);
    if(location && /^corridorFade/.test(name)) locations.add(location);
    return location;
   };
   gl.uniform4fv=function(location,values){
    if(location && locations.has(location)){
      const sample=[...values];
      if(String(window.corridorUploads.at(-1))!==String(sample)) window.corridorUploads.push(sample);
    }
    return send.apply(this,arguments);
   };
   // Preserve the whole scene and real GL uniforms. SwiftShader submits only
   // the four sampled frames, not the intervening walk; this is not FPS QA.
   window.rasterCorridor=false;
   for(const name of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced','drawRangeElements']){
    const draw=gl[name];
    if(draw)gl[name]=function(...args){if(window.rasterCorridor)return draw.apply(this,args)};
   }
   const raf=requestAnimationFrame.bind(window);
   let now,initial,last;
   window.speedDirector=()=>{initial=last;now=last;};
   window.cueElapsed=()=>now===undefined?0:(now-initial)/1000;
   window.requestAnimationFrame=callback=>raf(time=>{
     if(now!==undefined && time!==last) now+=249;
     last=time;callback(now??time);
   });
   window.captureCorridor=()=>{
    const {renderer,scene,camera}=nisScene();
    const probe=camera.clone();
    // Capture from a fixed camera above the player so the rig cannot mask lamps.
    probe.position.set(53.65,5.85,83.70);
    probe.lookAt(48.8,6.41,83.70);
    probe.updateMatrixWorld(true);
    const gl=renderer.getContext();
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,pix=new Uint8Array(w*h*4);
    const fixtureDist=(x,z)=>{
     const point=camera.position.clone().set(x,6.5869140625,z).project(probe);
     const ix=Math.round((point.x*.5+.5)*w),iy=Math.round((point.y*.5+.5)*h);
     if(ix<5||ix>w-6||iy<5||iy>h-6)throw Error('fixture not in capture '+[ix,iy,w,h]);
     const p=[];for(let y=iy-3;y<=iy+3;y++)for(let x=ix-6;x<=ix+6;x++){
       const a=(y*w+x)*4;
       p.push((pix[a]+pix[a+1]+pix[a+2])/3);
     }
     p.sort((a,b)=>b-a);
     return p.slice(0,6).reduce((sum,v)=>sum+v,0)/6;
    };
    window.rasterCorridor=true;
    try{
      renderer.render(scene,probe);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pix);
    }finally{window.rasterCorridor=false;}
    return {near:fixtureDist(50.40578,83.6992),far:fixtureDist(48.24578,83.6992),w,h,calls:renderer.info.render.calls, triangles:renderer.info.render.triangles, glError:gl.getError(),uniforms:corridorUploads.at(-1)};
   };
  });
  await page.goto(new URL('/?debug=1#play',origin).href);
  await page.waitForFunction(()=>typeof document.querySelector('#start-solo')?.onclick==='function');
  // Force selection in this diagnostic, never in the application bundle.
  await page.evaluate(()=>{const nativeRandom=Math.random;Math.random=()=>.005+nativeRandom()*.045;});
  await page.locator('#start-solo').click();
  await page.waitForFunction(()=>window.__nisDebug?.()?.cells>0,null,{timeout:95000});
  console.log('first scene entered');
  await page.locator('#viewport canvas').click({position:{x:45,y:88}});
  const idle=await page.evaluate(()=>{
   nisShot('atrium',-Math.PI/2-2.1993281844729027);
   const {camera,requestRender}=nisScene();
   camera.position.set(47.90078125,5.22009765625,83.69921875);
   camera.lookAt(50,5.22009765625,83.69921875);camera.updateMatrixWorld(true);requestRender();
   return captureCorridor();
  });
  console.log('Idle',JSON.stringify(idle));
  await page.evaluate(()=>speedDirector());
  await page.waitForFunction(()=>cueElapsed()>=33,null,{timeout:30000});
  await page.keyboard.down('KeyW');
  await page.waitForFunction(()=>nisScene().camera.position.x>=52.87,null,{timeout:15000});
  await page.keyboard.up('KeyW');
  console.log('Walked',await page.evaluate(()=>nisScene().camera.position.toArray()));
  // Stage captures at exact uploaded weights, before the next RAF increments.
  await page.evaluate(()=>{
    window.corridorCaptures={};
    function inspect(){
      const v=corridorUploads.at(-1);
      if(v?.[0]>45){
       if(!corridorCaptures.nearest && v[3]>.50 && v[7]===0) corridorCaptures.nearest=captureCorridor();
       if(!corridorCaptures.both && v[3]>.85 && v[7]>.85) corridorCaptures.both=captureCorridor();
      }
      if(!corridorCaptures.both)requestAnimationFrame(inspect);
    }
    requestAnimationFrame(inspect);
  });
  await page.waitForFunction(()=>corridorCaptures?.both,null,{timeout:26000});
  const captures=await page.evaluate(()=>corridorCaptures);
  console.log('Active',JSON.stringify(captures));
  await page.keyboard.press('Escape');
  const restored=await page.evaluate(()=>captureCorridor());
  console.log('Restored',JSON.stringify(restored));
  console.log('Renderer errors',errors);
  assert.deepEqual(errors,[]);
  for(const row of [idle,restored,captures.nearest,captures.both]){
   assert.ok(row.calls>100 && row.triangles>0);
   assert.equal(row.glError,0);
  }
  assert.ok(captures.nearest.uniforms[3]>.50 && captures.nearest.uniforms[7]===0);
  assert.ok(idle.near>captures.nearest.near+15);
  assert.ok(Math.abs(idle.far-captures.nearest.far)<8);
  assert.ok(idle.far>captures.both.far+15);
  assert.ok(Math.abs(idle.near-restored.near)<3&&Math.abs(idle.far-restored.far)<3);
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
