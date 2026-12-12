import {test} from 'node:test';
import assert from 'node:assert/strict';
import {splitFoley} from '../school-foley.js';

test('foley groups never repeat consecutive footsteps or spill into another bank',()=>{
  const data = Float32Array.from({length:32*720},(_,i)=>Math.floor(i/720));
  const pick = splitFoley({createBuffer(_,len){
    const out = new Float32Array(len);
    return {getChannelData:()=>out};
  }}, {getChannelData:()=>data,sampleRate:1000},()=>0);
  assert.deepEqual(['hard','hard','hard','hard','hard','wood','soft','sport','latch','paper','paper'].map(n=>pick(n).getChannelData(0)[0]),[0,1,2,3,0,4,8,12,21,30,31]);
  assert.equal(pick('other'),null);
  assert.equal(splitFoley({}, {getChannelData:()=>data.slice(0,720),sampleRate:1000}),null);
});
