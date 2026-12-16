import assert from 'node:assert/strict';
import test from 'node:test';

test('trusted input can open a live school mixer without unlocking mute or a hidden view', async t => {
  const contexts = [];
  const parameter = () => ({value: 0, setTargetAtTime() {}, cancelScheduledValues() {}});
  const node = () => ({gain: parameter(), frequency: parameter(), connect(next) { return next; }, start() {}});
  const document = new EventTarget();
  document.hidden = false;

  class TestAudioContext {
    state = 'suspended';
    sampleRate = 8000;
    currentTime = 1;
    destination = node();
    resumes = 0;
    constructor() { contexts.push(this); }
    createGain() { return node(); }
    createBiquadFilter() { return node(); }
    createOscillator() { return node(); }
    createBuffer(_channels, frames) {
      const data = new Float32Array(frames);
      return {getChannelData: () => data};
    }
    async resume() { this.resumes++; this.state = 'running'; }
  }
  globalThis.AudioContext = TestAudioContext;
  globalThis.document = document;
  const mixer = await import('../school-audio.js');
  t.after(() => {
    mixer.setSchoolAudio(false);
    delete globalThis.AudioContext;
    delete globalThis.document;
  });

  const input = (type, data = {}) => mixer.unlockSchoolAudioOnGameInput({type, isTrusted:true, ...data});
  input('keydown');
  mixer.setSchoolAudio(true);
  mixer.setSchoolAudioMix({master:0, ambience:0});
  input('keydown');
  mixer.setSchoolAudioMix({master:75, ambience:0});
  input('keydown', {isTrusted:false});
  input('keydown', {repeat:true});
  input('pointerdown', {pointerType:'mouse', button:2});
  input('pointerdown', {pointerType:'touch', button:0});
  input('pointercancel', {pointerType:'touch'});
  input('pointerup', {pointerType:'mouse'});
  input('pointerlockchange');
  document.hidden = true;
  input('keydown');
  document.hidden = false;
  assert.equal(contexts.length, 0, 'ineligible inputs do not start Web Audio');

  input('keydown');
  assert.equal(contexts.length, 1);
  const context = contexts[0];
  assert.equal(mixer.schoolAudioRunning(), true);
  input('pointerdown', {pointerType:'mouse', button:0});
  assert.equal(context.resumes, 1, 'a running context is not resumed again');

  for (const [type, properties] of [
    ['pointerup', {pointerType:'touch'}],
    ['pointerup', {pointerType:'pen'}],
    ['pointerdown', {pointerType:'mouse', button:0}],
    ['click', {}]
  ]) {
    context.state = 'suspended';
    input(type, properties);
    assert.equal(context.state, 'running', 'qualifies: ' + type + ' ' + properties.pointerType);
  }
  assert.equal(contexts.length, 1, 'all inputs reuse the existing mixer');
});
