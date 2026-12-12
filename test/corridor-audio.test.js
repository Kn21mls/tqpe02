import assert from 'node:assert/strict';
import test from 'node:test';

test('corridor dimming changes only lamp ballast gain, including unlock, mute and restore', async () => {
  const channels = [];
  const param = () => ({value: 0, ramps: [], setTargetAtTime(...args) { this.ramps.push(args); },
    cancelScheduledValues(time) { this.ramps = this.ramps.filter(ramp => ramp[1] < time); }});
  globalThis.AudioContext = class {
    state = 'running';
    currentTime = 12;
    sampleRate = 8000;
    destination = {};
    createGain() { const node = {connect: dest => dest, gain: param()}; channels.push(node); return node; }
    createBiquadFilter() { return {connect: dest => dest, frequency: param()}; }
    createOscillator() { return {connect: dest => dest, frequency: param(), start() {}}; }
    createBuffer(channels, length) { return {getChannelData: () => new Float32Array(length)}; }
  };
  try {
    const {setCorridorLampLoss, setSchoolAudio, unlockSchoolAudio, hushBallast} = await import('../school-audio.js');
    hushBallast();
    setCorridorLampLoss(.5);
    assert.equal(channels.length, 0, 'no context created by a gameplay cue');
    unlockSchoolAudio();
    const [bus, ballast, overtone, humReturn] = channels;
    assert.equal(ballast.gain.value, .021 * .85);
    assert.equal(bus.gain.value, 0, 'unlock during cue preserves mute');
    setSchoolAudio(true);
    setCorridorLampLoss(1);
    hushBallast();
    assert.deepEqual(humReturn.gain.ramps, [[.12, 12, .025], [1, 12.32, .17]]);
    assert.deepEqual(ballast.gain.ramps, [[.021 * .7, 12, .16]]);
    assert.deepEqual(bus.gain.ramps, [[.72, 12, .08]], 'lamp cue does not touch the spatial/effects bus');
    assert.deepEqual(overtone.gain.ramps, []);
    setCorridorLampLoss(2);
    assert.equal(ballast.gain.ramps.length, 1, 'out of range cannot further quiet the ballast');
    setCorridorLampLoss(0);
    assert.deepEqual(ballast.gain.ramps.at(-1), [.021, 12, .16]);
    setSchoolAudio(false);
    hushBallast();
    assert.deepEqual(humReturn.gain.ramps, [[1, 12, .04]]);
  } finally {delete globalThis.AudioContext;}
});
