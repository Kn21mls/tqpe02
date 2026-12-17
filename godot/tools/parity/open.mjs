// An interactive, disposable browser profile. Never connect to a live game service.
import {chromium,firefox,webkit} from 'playwright';
import {serve,stopPreviews} from './server.mjs';
import {existsSync} from 'node:fs';
import {once} from 'node:events';
import {mkdir} from 'node:fs/promises';

const check=process.argv.includes('--check');
const godot=process.argv.includes('--godot') || (!check && existsSync('build/godot/web/index.html') && !process.argv.includes('--three'));
const dir=godot?'build/godot/web':'dist';
let ok=false;
try{
  if(godot&&!existsSync(dir+'/index.html'))throw Error('Не найден экспорт Godot в build/godot/web. Создайте Web Export или выберите --three.');
  const url=await serve(dir,godot?4693:4692);
  for (const engine of check?[chromium,firefox,webkit]:[chromium]){
    let browser;
    try{
      browser=await engine.launch({headless:false,timeout:25000});
      const page=await browser.newPage(check?{viewport:{width:844,height:390},hasTouch:true,deviceScaleFactor:1}:{viewport:null});
      page.on('pageerror',e=>console.error(engine.name(),e.message.slice(0,260)));
      await page.goto(url+(godot?'/':'/room-305/index.html#solo'),{waitUntil:'domcontentloaded',timeout:60000});
      if(!check)console.log('Браузер открыт. Для завершения закрой окно игры.');
      const ready=page.waitForSelector(godot?'canvas':'#tour.live-view #viewport canvas',{timeout:engine===firefox?150000:85000});
      if(check){
        await ready;
        const gl=await page.evaluate(()=>[...document.querySelectorAll('canvas')].some(c=>!!c.getContext('webgl2')));
        if(!gl)throw Error('No WebGL 2 canvas');
        await page.waitForTimeout(900);
        await mkdir('build/godot/mac',{recursive:true});
        await page.screenshot({path:'build/godot/mac/'+engine.name()+'.png',timeout:45000});
        console.log('LANDSCAPE',engine.name(),browser.version(),'844x390 WebGL2');
      }else{
        ready.catch(e=>console.warn(e.message.slice(0,200)));
        await once(browser,'disconnected');
      }
      if(engine===chromium)ok=true;
    }catch(error){
      if(check){
        process.exitCode=1;
        const page=browser?.contexts()[0]?.pages()[0];
        if(page){
          console.error(engine.name(),await page.locator('body').innerText({timeout:3000}).then(s=>s.slice(-450)).catch(()=>'No page'));
          await page.screenshot({path:'build/godot/mac/'+engine.name()+'-error.png',timeout:8000}).catch(()=>{});
        }
      }
      console.error('LAUNCH',engine.name(),String(error).slice(0,610));
    }finally{await browser?.close();}
  }
}finally{stopPreviews();}
if(!ok)process.exitCode=1;
