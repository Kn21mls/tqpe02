import assert from 'node:assert/strict';
import test from 'node:test';
import {afterHoursPCM} from '../after-hours-audio.js';

test('each dry source has a bounded, room-dependent reflection and quiet edges', () => {
  for (const kind of ['relay', 'drag', 'bell', 'footfall']) {
    const small = afterHoursPCM(kind, '305'), gym = afterHoursPCM(kind, 'gym');
    assert.deepEqual(gym.slice(0, 190), small.slice(0, 190));
    assert.notDeepEqual(gym.slice(200, 1000), small.slice(200, 1000));
    assert(gym.length > small.length);
    for (const data of [small, gym]) {
      assert(data.every(n => Number.isFinite(n) && Math.abs(n) < .9));
      assert(data.some(n => Math.abs(n) > .3));
      assert(Math.abs(data[0]) === 0 && Math.abs(data.at(-1)) < 1e-5);
    }
  }
});

test('one room bed, phase edges, cover, mode safety, mute and foreground lifecycle', async () => {
  const sources = [], tones = [];
  const param = () => ({value: 0, changes: [], setTargetAtTime(value, time, smooth) {
    assert(Number.isFinite(value));
    this.changes.push({value, time, smooth});
  }});
  const node = other => ({connect(target) { this.next = target; return target; },
    disconnect() { this.next = null; }, ...other});
  const visibility = new EventTarget();
  globalThis.document = visibility;
  globalThis.AudioContext = class {
    state = 'running'; currentTime = 10; destination = {}; sampleRate = 48000;
    createBuffer(n, size, rate) {
      const channels = Array.from({length:n}, () => new Float32Array(size));
      return {getChannelData(i) { return channels[i]; }, duration: size / rate};
    }
    createOscillator() {
      const osc = node({frequency: param(), start() {}});
      tones.push(osc);
      return osc;
    }
    createBufferSource() {
      return node({start() { sources.push(this); }, stop() { this.stopped = true; }});
    }
    createGain() { return node({gain: param()}); }
    createBiquadFilter() { return node({frequency: param()}); }
    createStereoPanner() { return node({pan: param()}); }
  };
  const api = await import('../school-audio.js');
  const frame = {mode:'free', active:true, phase:'idle', zone:'gallery', kind:'bell',
    strength:1, pan:.8, distance:5, occluded:false};
  const draw = changes => api.updateAfterHoursAudio(Object.assign(frame, changes));
  try {
    draw();
    assert.equal(tones.length, 0);
    api.unlockSchoolAudio();
    api.setSchoolAudio(true);
    const {context, destination} = api.schoolAudioOutput('ambience');
    const hum = tones[0].next.gain;
    const beat = api.createRoomToneBeat();
    draw();
    assert.equal(sources.length, 0, 'the street loop is assembled incrementally');
    for (let i = 0; i < 60; i++) draw();
    const air = sources[0];
    assert.equal(air.loop, true);
    assert.equal(air.next.next.next, destination);
    assert.notDeepEqual(air.buffer.getChannelData(0), air.buffer.getChannelData(1));
    for (const ch of [0, 1]) {
      const pcm = air.buffer.getChannelData(ch);
      assert(Math.abs(pcm[0]) === 0 && Math.abs(pcm.at(-1)) === 0);
      assert(pcm.every(n => Number.isFinite(n) && Math.abs(n) < 1));
    }
    for (let i = 0; i < 60; i++) draw();
    assert.equal(air.next.next.gain.changes.length, 1);
    draw({zone:'305'});
    assert(air.next.frequency.changes.at(-1).value < air.next.frequency.value);
    assert(air.next.frequency.changes.at(-1).smooth > .3);
    draw({phase:'hush'});
    assert(hum.changes.at(-1).value < hum.value);
    assert.equal(beat.start('hush'), false);
    draw({phase:'signal'});
    const cue = sources[1], gain = cue.next.next.gain, pan = cue.next.next.next;
    assert.equal(pan.next, destination);
    assert.equal(pan.pan.value, .8);
    context.currentTime += .12;
    draw({occluded:true, pan:-.6, distance:20});
    assert(gain.changes.at(-1).value < gain.changes[0].value * .4);
    assert.equal(pan.pan.changes.at(-1).value, -.6);
    assert.equal(cue.next.frequency.changes.at(-1).value, 570);
    draw({phase:'echo'});
    assert.equal(hum.changes.at(-1).value, hum.value);
    draw({mode:'chaos', phase:'signal'});
    assert(cue.stopped);
    draw({mode:'seek', kind:'footfall'});
    draw({mode:'hunt', kind:'relay', phase:'hush'});
    api.setCoverAudio(true);
    draw({phase:'signal'});
    api.setCoverAudio(false);
    draw();
    assert.equal(sources.length, 2, 'no repeated strike, fake Seek player, Chaos event or catch-up');
    draw({phase:'idle'});
    draw({phase:'signal'});
    assert.equal(sources.length, 3);
    api.setSchoolAudioMix({intensity:0});
    assert(sources[2].stopped && !air.stopped);
    assert.equal(hum.changes.at(-1).value, hum.value);
    api.setSchoolAudioMix({ambience:0});
    draw();
    assert(air.stopped && !air.next);
    api.setSchoolAudioMix({});
    draw({mode:'operators', phase:'idle'});
    assert.equal(sources.length, 4);
    visibility.hidden = true;
    visibility.dispatchEvent(new Event('visibilitychange'));
    draw();
    assert(sources[3].stopped);
    assert.equal(sources.length, 4);
    visibility.hidden = false;
    visibility.dispatchEvent(new Event('visibilitychange'));
    draw();
    draw({active:false});
    assert(sources[4].stopped);
  } finally {
    api.setSchoolAudio(false);
    delete globalThis.AudioContext;
    delete globalThis.document;
  }
});
