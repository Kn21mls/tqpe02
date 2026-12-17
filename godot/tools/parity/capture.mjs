// Playwright drives the real Three.js Solo and a probe-only Godot export.
import {build} from 'esbuild';
import {relative} from 'node:path';
import {chromium} from 'playwright';
import {serve,stopPreviews} from './server.mjs';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {PNG} from 'pngjs';
import {views} from './views.mjs';
const viewport={width:640,height:360};
const selected=views.slice(0,Number(process.env.NIS_VIEWS||views.length));
assert.ok(selected.length);
const root='build/godot/parity';
const manifest=JSON.parse(await readFile('dist/room-305/school-map.json'));
const frames=[];
async function engine(kind){
  const three=kind==='three';
  const origin=await serve(three?'dist':'build/godot/probe/web',three?4692:4693);
  const browser=await chromium.launch({
    executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,
    args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage',
      ...(process.env.NIS_WEB_SOFTWARE?['--use-gl=angle','--use-angle=swiftshader']:[])]
  });
  try {
    const page=await browser.newPage({viewport,deviceScaleFactor:1});
    if(three){
      // Intercept only the test page. Preserve the release renderer, Solo and camera.
      const result=await build({entryPoints:['app.js'],outdir:'dist/room-305/_solo',
        bundle:true,splitting:true,format:'esm',minify:true,write:false,chunkNames:'chunks/[name]-[hash]',
        define:{NIS_RC07:'true',NIS_BUILD_IDENTITY:'null'},plugins:[{name:'pose',setup(api){
          api.onLoad({filter:/[/\\]tour\.js$/},async ({path})=>({loader:'js',
            contents:(await readFile(path,'utf8')).replace('function renderSchoolView(view, exposure = 1, labCapture) {',
              '$&\n if(window.nisRoutePose) view=window.nisRoutePose();')+'\n'+await readFile(new URL('reference.js.in',import.meta.url),'utf8')}));
        }}]});
      const chunks=new Map(result.outputFiles.map(f=>['/'+relative('dist',f.path).replaceAll('\\','/'),Buffer.from(f.contents)]));
      assert.ok([...chunks.values()].some(c=>Buffer.from(c).includes('nisParityShot')),'Missing reference probe');
      await page.route(url=>chunks.has(url.pathname),route=>{
        const body=chunks.get(new URL(route.request().url()).pathname);
        return body?route.fulfill({contentType:'text/javascript',body}):route.continue();
      });
    }
    const errors=[];
    page.on('response',r=>{if(r.status()>=400&&r.url().startsWith(origin))console.warn('HTTP',r.status(),r.url());});
    page.on('console',m=>{if(m.type()==='error') console.warn('Browser:',m.text().slice(0,320));});
    page.on('pageerror',e=>{console.error(String(e));errors.push(String(e));});
    page.on('console',m=>{if(/SCRIPT ERROR|SHADER ERROR|WebGL context lost|^ERROR:|GL_INVALID/.test(m.text())){
      console.error(m.text().slice(0,450));errors.push(m.text().slice(0,450));}});
    await page.addInitScript(()=>localStorage.setItem('tapeSettings',JSON.stringify({
      quality:'medium',fov:72,effects:false,'school-audio':false,'stride-camera':false})));
    await mkdir(root+'/'+kind,{recursive:true});
    const start=Date.now();
    await page.goto(origin+(three?'/room-305/index.html?debug=1&presenceQA=1&presenceSeed=41&parity=1#solo':'/?parity'),
      {waitUntil:'domcontentloaded',timeout:90000});
    page.setDefaultTimeout(90000);
    await page.waitForSelector(three?'#tour.live-view #viewport canvas':'canvas[data-nis-ready=true]',{timeout:140000}).catch(async err=>{
      console.error(await page.evaluate(()=>[document.body.innerText.slice(-750),window.location.pathname,typeof window.nisParityShot]));
      throw err;
    });
    const ready=Date.now()-start;
    console.log(kind,'ready',ready);
    for(const pose of selected){
      if(kind==='before'&&pose.lit)continue;
      const before=Date.now();
      let result;
      if(three){
        result=await page.evaluate(view=>window.nisParityShot(view),pose);
      }else{
        await page.evaluate(v=>document.querySelector('canvas').setAttribute('data-pose',JSON.stringify(v)),pose);
        await page.waitForFunction(id=>JSON.parse(document.querySelector('canvas').getAttribute('data-result')||'{}').id===id,pose.id,{timeout:150000,polling:200});
        result=await page.evaluate(()=>({...JSON.parse(document.querySelector('canvas').getAttribute('data-result')),image:window.nisPoseImage}));
      }
      const {image,...meta}=result;
      assert.equal(meta.map,manifest.geometry.sha256);
      assert.equal(meta.fov,72);
      const delta=pose.t.map((v,i)=>v-pose.p[i]);
      for(let i=0;i<3;i++){
        assert.ok(Math.abs(meta.p[i]-pose.p[i])<.001);
        assert.ok(Math.abs(meta.d[i]-delta[i]/Math.hypot(...delta))<.0001);
      }
      const bytes=Buffer.from(image,'base64');
      const {width,height,data}=PNG.sync.read(bytes);
      assert.equal(width,viewport.width);assert.equal(height,viewport.height);
      const row={kind,...meta,ready,ms:Date.now()-before,width,height};
      await writeFile(root+'/'+kind+'/'+pose.id+'.png',bytes);
      frames.push(row);
      await writeFile(root+'/'+kind+'/frames.json',JSON.stringify(frames.filter(f=>f.kind===kind),null,2));
      let lo=255,hi=0,avg=0;
      for(let i=0;i<data.length;i+=4){lo=Math.min(lo,data[i]);hi=Math.max(hi,data[i]);avg+=data[i];}
      console.log('SHOT',kind,pose.id,row.ms,lo,hi,Math.round(avg/width/height));
      assert.ok(hi-lo>8,'Blank '+pose.id);
    }
    const gallery=views.find(v=>v.id==='gallery');
    const route=Array.from({length:29},(_,i)=>{
      const move=([x,y,z])=>[x,y,z+i*.08];
      return {p:move(gallery.p),t:move(gallery.t)};
    });
    let times;
    if(three){
      times=await page.evaluate(r=>Promise.race([window.nisRoute(r),
        new Promise((_,reject)=>setTimeout(()=>reject(Error('Route stalled')),180000))]),route);
    }else{
      await page.evaluate(v=>document.querySelector('canvas').setAttribute('data-pose',JSON.stringify(v)),{...gallery,id:'walk',route});
      await page.waitForFunction(()=>document.querySelector('canvas').hasAttribute('data-time'),null,{timeout:180000,polling:500});
      times=await page.evaluate(()=>JSON.parse(document.querySelector('canvas').getAttribute('data-time')));
    }
    assert.equal(times.length,route.length);
    const deltas=times.slice(5).map((s,i)=>s-times[i+4]).sort((a,b)=>a-b);
    const perf={kind,ready,frames:deltas.length,fps:1000*deltas.length/(times.at(-1)-times[4]),
      p95:deltas[Math.ceil(.95*deltas.length)-1],deltas};
    console.log('MOTION',JSON.stringify(perf));
    await writeFile(root+'/'+kind+'/timing.json',JSON.stringify(perf,null,2));
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
}
try {for(const kind of (process.env.NIS_KIND?[process.env.NIS_KIND]:['three','godot']))await engine(kind);}
finally{stopPreviews();}
