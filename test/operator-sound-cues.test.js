import assert from 'node:assert/strict';
import test from 'node:test';
import {fillOperatorCue,operatorCueProfile} from '../operator-sound-cues.js';
test('tape replay cues are finite, faded, short and quiet; no unrecognised action is synthesized',()=>{
  const rate=24000;
  for(const kind of ['review-start','review-end','review-door','review-landing']){
    const q=operatorCueProfile(kind);
    assert.ok(q.length<=.22 && q.gain<=.12);
    const sample=new Float32Array(Math.ceil(rate*q.length));
    assert.equal(fillOperatorCue(sample,rate,kind,()=>1),true);
    assert.equal(sample[0],0);
    for(const x of sample) assert.ok(Number.isFinite(x) && Math.abs(x)*q.gain<.1);
    assert.ok(Math.abs(sample.at(-1))<.006);
  }
  assert.equal(operatorCueProfile('playerLocation'),null);
  const empty=new Float32Array(10);
  assert.equal(fillOperatorCue(empty,rate,'__proto__'),false);
  assert.ok(empty.every(x=>x===0));
});
