import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compare} from './report.mjs';
import {views} from './views.mjs';

const flat=(v,w=13,h=11)=>({width:w,height:h,data:Buffer.alloc(w*h*4,v)});
test('Identical flat fields including partial windows',()=>{
  const {metrics:m}=compare(flat(32),flat(32));
  assert.equal(m.ssim,1);assert.equal(m.mae,0);assert.equal(m.psnr,null);
});
test('Brightness, full RGB error, SSIM and fixed heatmap range',()=>{
  const {metrics:m,heat}=compare(flat(0),flat(255));
  assert.equal(m.ssim,.0001);assert.equal(m.deltaY,255);assert.equal(m.psnr,0);
  assert.equal(m.deltaContrast,0);assert.equal(m.mae,255);
  assert.deepEqual([...heat.data.subarray(0,4)],[255,255,0,255]);
  assert.throws(()=>compare(flat(1),flat(1,14)));
});
test('No averaging away geometry shifts or accepting duplicate cameras',()=>{
  const a=flat(0),b=flat(0);
  a.data[20]=255;b.data[24]=255;
  assert.ok(compare(a,b).metrics.ssim<.99);
  assert.equal(views.length,new Set(views.map(v=>v.id)).size);
  assert.equal(views.length,new Set(views.map(v=>JSON.stringify([v.p,v.t,v.lit]))).size);
  assert.ok(new Set(views.map(v=>JSON.stringify([v.p,v.t]))).size>=30);
});
