import {PNG} from 'pngjs';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {views} from './views.mjs';

const lum=(a,i)=>.2126*a[i]+.7152*a[i+1]+.0722*a[i+2];
const round=n=>Number(n.toFixed(5));

// Full-frame luminance SSIM, 8x8 uniform windows, population covariance.
// RGB error and PSNR are evaluated separately on all three sRGB channels.
export function compare(a,b){
  const {width:w,height:h}=a;
  assert.ok(w>0&&h>0&&w===b.width&&h===b.height,'Resolution mismatch');
  const heat=new PNG({width:w,height:h});
  const N=w*h,C1=2.55**2,C2=7.65**2;
  let abs=0,se=0,score=0,sa=0,sb=0,saa=0,sbb=0;
  for(let y=0;y<h;y+=8)for(let x=0;x<w;x+=8){
    let n=0,ax=0,bx=0,aa=0,bb=0,ab=0;
    for(let v=y;v<Math.min(h,y+8);v++)for(let u=x;u<Math.min(w,x+8);u++){
      const i=4*(v*w+u),l=lum(a.data,i),r=lum(b.data,i);
      n++;ax+=l;bx+=r;aa+=l*l;bb+=r*r;ab+=l*r;
      let error=0;
      for(let c=0;c<3;c++){
        const delta=Math.abs(a.data[i+c]-b.data[i+c]);
        abs+=delta;se+=delta*delta;error+=delta;
      }
      const t=Math.min(1,error/192);
      heat.data[i]=Math.round(255*Math.min(1,2*t));
      heat.data[i+1]=Math.round(255*Math.max(0,2*t-1));
      heat.data[i+2]=Math.round(88*Math.sin(Math.PI*t));
      heat.data[i+3]=255;
    }
    sa+=ax;sb+=bx;saa+=aa;sbb+=bb;
    const m=ax/n,k=bx/n;
    score+=n*(2*m*k+C1)*(2*(ab/n-m*k)+C2)/((m*m+k*k+C1)*(aa/n-m*m+bb/n-k*k+C2));
  }
  const sd=(sum,sq)=>Math.sqrt(Math.max(0,sq/N-(sum/N)**2));
  return {heat,metrics:{ssim:round(score/N),psnr:se?round(10*Math.log10(255**2*3*N/se)):null,
    mae:round(abs/(N*3)),threeY:round(sa/N),godotY:round(sb/N),deltaY:round((sb-sa)/N),
    deltaContrast:round(sd(sb,sbb)-sd(sa,saa))}};
}

export async function report(dir,expected=views){
  const records=async kind=>JSON.parse(await readFile(resolve(dir,kind,'frames.json')));
  const rows=[...await records('three'),...await records('godot')];
  const before=await records('before').catch(e=>{if(e.code==='ENOENT')return [];throw e});
  const table=[];
  await mkdir(resolve(dir,'heat'),{recursive:true});
  for(const view of expected){
    const {id}=view;
    const pair=['three','godot'].map(kind=>rows.find(x=>x.id===id&&x.kind===kind));
    assert.ok(pair.every(Boolean),'Missing pair '+id);
    const [a,b]=pair;
    assert.equal(a.map,b.map);
    assert.equal(a.fov,b.fov);
    for(const k of ['p','d'])assert.ok(a[k].every((x,i)=>Math.abs(x-b[k][i])<.001),'Camera drift '+id);
    const im=await Promise.all(['three','godot'].map(async kind=>PNG.sync.read(await readFile(resolve(dir,kind,id+'.png')))));
    const {heat,metrics}=compare(...im);
    await writeFile(resolve(dir,'heat',id+'.png'),PNG.sync.write(heat));
    console.log('PARITY',id,JSON.stringify(metrics));
    if(before.length&&!view.lit){
      const baseline=before.find(x=>x.id===id);
      assert.ok(baseline && baseline.map===a.map && baseline.fov===a.fov);
      for(const k of ['p','d'])assert.ok(a[k].every((x,i)=>Math.abs(x-baseline[k][i])<.001));
      const previous=PNG.sync.read(await readFile(resolve(dir,'before',id+'.png')));
      metrics.before=compare(im[0],previous).metrics.ssim;
      console.log('BASELINE',id,metrics.before);
    }
    table.push({id,...metrics});
  }
  const avg=k=>round(table.reduce((s,r)=>s+r[k],0)/table.length);
  const summary={frames:table.length,ssim:avg('ssim'),mae:avg('mae'),deltaY:avg('deltaY'),pass:table.filter(r=>r.ssim>=.95).length};
  console.log('PARITY_SUMMARY',JSON.stringify(summary));
  await writeFile(resolve(dir,'metrics.json'),JSON.stringify({summary,table},null,2));
  const html=await readFile(new URL('./viewer.html',import.meta.url),'utf8');
  await writeFile(resolve(dir,'index.html'),html.replace('/*REPORT*/null',JSON.stringify({summary,table,baseline:!!before.length})));
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  await report(process.argv[2]||'build/godot/parity',views.slice(0,Number(process.env.NIS_VIEWS||views.length)));
