import assert from 'node:assert/strict';
import test from 'node:test';

test('the real mixer routes lamp starter only to ambience, while impacts keep spatial reflections', async () => {
  const panners = [], convolvers = [];
  let starts = 0;
  const filters = [];
  const param = () => ({value: 0, setTargetAtTime() {}, setValueAtTime() {}});
  const node = (extra = {}) => ({
    outputs: [],
    connect(other) { this.outputs.push(other); return other; },
    disconnect() { this.outputs.length = 0; },
    ...extra,
  });
  const xyz = name => Object.fromEntries(['X','Y','Z'].map(axis => [name + axis, param()]));
  globalThis.AudioContext = class {
    state = 'running';
    currentTime = 14;
    sampleRate = 8000;
    destination = {};
    createGain() { return node({gain: param()}); }
    createOscillator() { return node({frequency: param(), start() {}}); }
    createBiquadFilter() { const filter = node({frequency: param()}); filters.push(filter); return filter; }
    createDelay() { return node({delayTime: param()}); }
    createBufferSource() { return node({playbackRate: param(), start() { starts++; }, stop() {}}); }
    createPanner() { const panner = node(xyz('position')); panners.push(panner); return panner; }
    createConvolver() { const convolver = node(); convolvers.push(convolver); return convolver; }
    createBuffer(channels, length) {
      const data = Array.from({length: channels}, () => new Float32Array(length));
      return {numberOfChannels: channels, getChannelData: index => data[index]};
    }
  };
  const audio = await import('../school-audio.js');
  try {
    audio.unlockSchoolAudio();
    audio.setSchoolAudio(true);
    const itemLocation = {point: {x: 1, y: 2, z: -2}};
    audio.playLampStarter(itemLocation);
    assert.equal(panners.length, 1);
    assert.deepEqual(panners[0].outputs, [audio.schoolAudioOutput('ambience').destination]);
    assert.equal(convolvers.length, 0, 'lamp ambience never allocates an effects return');

    audio.playImpact(.6, 0, [105, 1800], itemLocation);
    assert.equal(convolvers.length, 1);
    assert.deepEqual(panners[1].outputs, [audio.schoolAudioOutput('effects').destination, convolvers[0]]);
    audio.playImpact(.5, 0, [105, 1800], itemLocation);
    assert.equal(convolvers.length, 1, 'physical sounds share one short impulse response');

    audio.setSchoolAudioMix({ambience: 0, effects: 0, interface: 0, threat: 0});
    const before = starts;
    audio.playLightSwitch(itemLocation, true);
    audio.playLampStarter(itemLocation);
    audio.playStudentExhale();
    audio.playImpact(.5, 0, [105, 1800], itemLocation);
    audio.playPhoneSound('start');
    assert.equal(starts, before, 'zero suppresses new voices even with no processed audio blocks');
    assert.equal(panners.length, 3);
    assert.equal(audio.schoolAudioOutput('threat'), null);
    audio.setSchoolAudioMix({effects: 65});
    audio.playStudentExhale();
    assert.equal(starts, before + 1, 'a fresh event after restoring its channel is permitted');

    let probes = 0;
    const floor = () => {
      probes++;
      return {object: {material: {name: 'V15 • синяя разметка'}}};
    };
    audio.playJump(false, floor);
    assert.equal(probes, 0, 'an air-grace jump has no support cue');
    audio.playJump(true, () => { probes++; return null; });
    assert.equal(starts, before + 1, 'a nearby edge/bad probe has no false floor sound');
    audio.playJump(true, floor);
    assert.equal(probes, 2);
    assert.equal(starts, before + 2, 'a confirmed sport-floor takeoff makes one sound');
    assert.equal(filters.at(-1).frequency.value, 1950, 'sports profile, not the 3100 Hz hard floor');
    audio.setSchoolAudioMix({effects: 0});
    audio.playJump(true, floor);
    assert.equal(probes, 2, 'explicit mute adds no support probe');

    audio.setSchoolAudioMix({effects: 75, ambience: 80});
    audio.schoolAudioOutput('effects').context.currentTime = 26;
    const prior = starts;
    audio.playLightSwitch(null, true);
    audio.playLightSwitch({...itemLocation, blocked:true}, true);
    assert.equal(starts, prior);
    audio.playLightSwitch(itemLocation, false);
    assert.equal(starts, prior + 1, 'off has a detent, never a lamp strike');
    assert.equal(panners.at(-1).outputs[0], audio.schoolAudioOutput('effects').destination);
    audio.playLightSwitch(itemLocation, true);
    assert.equal(starts, prior + 3, 'power-on strikes once in addition to the switch');
    assert.equal(panners.at(-1).outputs[0], audio.schoolAudioOutput('ambience').destination);
    audio.playLightSwitch(itemLocation, false);
    audio.playLightSwitch(itemLocation, true);
    assert.equal(starts, prior + 5, 'a fast reversal never loses the mechanical click');

  } finally {
    audio.setSchoolAudio(false);
    delete globalThis.AudioContext;
  }
});
