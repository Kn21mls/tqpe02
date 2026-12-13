import assert from 'node:assert/strict';
import test from 'node:test';
import {chaosBag, chaosBearing, insideDeliveryZone} from '../chaos-delivery.js';

test('Chaos bags are repeatable per room, vary across room seeds and never repeat on a bag boundary', () => {
  const sequence = (code) => {
    let last;
    return Array.from({length:18}, (_, i) => (last = chaosBag(code, i+1, last, true)).kind);
  };
  const sample = sequence('0000000000');
  assert.deepEqual(sample, sequence('0000000000'));
  assert.notDeepEqual(sample, sequence('1111111111'));
  for (let i=0; i<sample.length; i+=3) {
    assert.equal(new Set(sample.slice(i,i+3)).size,3);
    if (i) assert.notEqual(sample[i-1], sample[i]);
  }
  assert.equal(chaosBag('0000000000',3,null,false).kind,'classic');
});

test('Chaos directions follow the camera and drop prompts share the exact scoring bounds', () => {
  const origin = {x:2,y:.92,z:1};
  assert.deepEqual(chaosBearing(origin,0,2,-4),{arrow:'↑',metres:5});
  assert.deepEqual(chaosBearing(origin,Math.PI/2,2,-4),{arrow:'→',metres:5});
  assert.deepEqual(chaosBearing(origin,-Math.PI/2,2,-4),{arrow:'←',metres:5});
  assert.equal(chaosBearing(origin,0,2,1).arrow,'');
  assert.equal(insideDeliveryZone([2,.91,2.44],origin),true);
  assert.equal(insideDeliveryZone([2,.91,2.46],origin),false);
  assert.equal(insideDeliveryZone([2,1.75,1],origin),false);
});
