import test from 'node:test';
import assert from 'node:assert/strict';
import {lightingProbeMap,lightingPresets,lightingProbeRequest,lightingProbeShader,useLightingProbe} from '../lighting-probe.js';

test('lighting variants need explicit loopback URL, pinned map and Solo rules',()=>{
  assert.equal(lightingProbeRequest('localhost',''),null);
  assert.equal(lightingProbeRequest('nisfiles.vercel.app','?lightingProbe=tungsten'),null);
  assert.equal(lightingProbeRequest('192.168.1.3','?lightingProbe=tungsten'),null);
  assert.equal(lightingProbeRequest('localhost','?lightingProbe=typo'),null);
  const requested=lightingProbeRequest('localhost','?lightingProbe=tungsten');
  assert.equal(requested,'tungsten');
  assert.equal(useLightingProbe(requested,lightingProbeMap,true,null),true);
  assert.equal(useLightingProbe(requested,lightingProbeMap,true,{}),false);
  assert.equal(useLightingProbe(requested,lightingProbeMap,false,null),false);
  assert.equal(useLightingProbe(requested,'wrong-map',true,null),false);
  assert.deepEqual(lightingPresets.baseline,[1,1,1]);
});
test('mood variation is a scoped grade uniform, no texture or secondary lighting pass',()=>{
  const grade={value:lightingPresets.fluorescent};
  const shader={uniforms:{},fragmentShader:'original'};
  lightingProbeShader(shader,grade);
  assert.equal(shader.uniforms.schoolMoodGrade,grade);
  assert.match(shader.fragmentShader,/schoolMood\(vec3 position\)/);
  assert.match(shader.fragmentShader,/smoothstep/);
  assert.doesNotMatch(shader.fragmentShader,/texture|sampler/);
  assert.match(shader.fragmentShader,/original$/);
});
