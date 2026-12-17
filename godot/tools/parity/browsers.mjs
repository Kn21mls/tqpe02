// Distinguish a failed OS launch from a missing WebGL2 driver or a game error.
import {chromium,webkit,firefox} from 'playwright';
import assert from 'node:assert/strict';
for(const engine of [chromium,firefox,webkit]){
  let browser;
  try{
    browser=await engine.launch({timeout:20000});
    const page=await browser.newPage({viewport:{width:844,height:390},hasTouch:true});
    await page.setContent('<canvas width="844" height="390"></canvas>');
    const probe=await page.evaluate(()=>{
      const gl=document.querySelector('canvas').getContext('webgl2');
      if(!gl)return {webgl2:false};
      gl.clearColor(.25,.5,.75,1);gl.clear(gl.COLOR_BUFFER_BIT);
      const rgb=new Uint8Array(4);
      gl.readPixels(1,1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgb);
      return {webgl2:true,rgb:[...rgb]};
    });
    console.log(process.platform,engine.name(),browser.version(),probe);
    if(engine===chromium)assert.ok(probe.webgl2 && probe.rgb[2]>180);
  }catch(e){
    console.error(engine.name(),String(e).slice(0,700));
    if(engine===chromium)process.exitCode=1;
  }finally{await browser?.close();}
}
