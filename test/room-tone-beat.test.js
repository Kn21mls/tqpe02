import test from 'node:test';
import assert from 'node:assert/strict';
import {roomBeatPCM} from '../room-beat-foley.js';

test('two distinct, bounded pieces of original foley return to zero at every supported rate', () => {
  for (const rate of [8000, 22050, 44100, 48000, 96000]) {
    const samples = ['step', 'after'].flatMap(kind => [0, 1].map(variant => roomBeatPCM(kind, rate, variant)));
    for (const pcm of samples) {
      assert(Math.abs(pcm[0]) === 0 && Math.abs(pcm.at(-1)) === 0);
      assert(pcm.length < rate / 2 && pcm.some(n => Math.abs(n) > .1));
      assert(pcm.every(n => Number.isFinite(n) && Math.abs(n) < .96));
    }
    assert.notDeepEqual(samples[0], samples[1]);
    assert.notDeepEqual(samples[2], samples[3]);
    assert(samples[0].slice(.22 * rate).some(n => Math.abs(n) > .048));
  }
});

test('one spatial contact or an absence, never a global mute or deferred catch-up', async () => {
  const gain = [], panners = [], voices = [];
  const node = (extra={}) => ({connect(target) {this.target = target; return target;}, disconnect() {}, ...extra});
  const parameter = () => ({value:0, changes:[],
    setTargetAtTime(value, time, t) {this.changes.push([value, time, t]);},
    cancelScheduledValues(time) {this.changes = this.changes.filter(c => c[1] < time);}});
  globalThis.AudioContext = class {
    state = 'running'; currentTime = 1; sampleRate = 8000; destination = {};
    createOscillator() {return node({frequency:parameter(), start(){}});}
    createBuffer(_, size) {const data = new Float32Array(size); return {getChannelData:() => data};}
    createGain() {const g = node({gain:parameter()}); gain.push(g.gain); return g;}
    createPanner() {
      const p = node({setPosition(...v) {this.xyz=v;}});
      panners.push(p);
      return p;
    }
    createBufferSource() {return node({playbackRate:parameter(), start() {voices.push(this);}, stop() {}});}
    createBiquadFilter() {return node({frequency:parameter()});}
  };
  const api = await import('../school-audio.js');
  const beat = api.createRoomToneBeat({random: () => .5});
  const source = {point:{x:1,y:2,z:3}};
  try {
    assert.equal(beat.start('hush'),false, 'no autoplay');
    api.unlockSchoolAudio();
    api.setSchoolAudio(true);
    const {context, destination} = api.schoolAudioOutput('ambience');
    const [master, ballast, , local] = gain;
    const before=master.changes.slice();
    assert.equal(beat.start('after', null), false);
    assert.equal(beat.start('step', {point:{x:0,y:NaN,z:3}}), false);
    assert.equal(beat.start('hush', null, 0), false);
    assert.equal(beat.start('hush'), true);
    assert.equal(beat.start('after', source), false, 'one event at a time');
    assert(local.changes[0][0] < .1 && local.changes[1][0] === 1);
    assert.deepEqual(master.changes, before);
    assert.deepEqual(ballast.changes, []);
    context.currentTime += 2;
    assert.equal(beat.update(.05, false), false);
    assert.equal(local.changes.at(-1)[0], 1);
    assert.equal(voices.length, 0);
    assert.equal(beat.start('after', source), true);
    source.point.x = 5;
    context.currentTime += 1.5;
    beat.update(.02); beat.update(.02);
    assert.equal(voices.length, 1);
    assert.deepEqual(panners[0].xyz,[1,2,3], 'world point frozen, not head-locked');
    assert.equal(panners[0].target, destination);
    api.setSchoolAcoustics('stairs');
    assert.equal(beat.update(.01), false);
    assert.equal(beat.start('after', source), true);
    context.currentTime += 3;
    beat.update(.05);
    assert.equal(voices.length, 1, 'no late tick after a stall');
    api.setCoverAudio(true);
    assert.equal(beat.start('step', source),false);
    api.setCoverAudio(false);
    assert.equal(beat.start('step', source, .42),true);
    assert.equal(voices.length, 2);
    assert.equal(panners[1].target, destination);
    api.setSchoolAudioMix({ambience:0});
    assert.equal(beat.update(.02), false);
    assert.equal(beat.start('hush'), false);
    api.setSchoolAudioMix({ambience:85});
    assert.equal(beat.start('hush'), true);
    const audibleMix = master.changes.slice();
    api.setSchoolAudioMix({ambience:85, intensity:0});
    assert.equal(local.changes.at(-1)[0], 1, 'restore ballast without a render frame');
    assert.deepEqual(master.changes, audibleMix, 'regular gameplay sound remains');
    assert.equal(beat.start('step', source), false);
    api.setSchoolAudioMix({ambience:85, intensity:80});
    assert.equal(beat.start('after',source),true);
    api.setSchoolAudio(false);
    api.setSchoolAudio(true);
    context.currentTime += 1.5;
    assert.equal(beat.update(.02), false);
    assert.equal(voices.length,2);
  } finally {
    api.setSchoolAudio(false);
    delete globalThis.AudioContext;
  }
});
