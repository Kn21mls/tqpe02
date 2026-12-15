import assert from 'node:assert/strict';
import test from 'node:test';

// Trace the connections made by setup(), not the order in which gain nodes
// happen to be created. No game-only getter or synthetic alternate mixer.
test('local room tone follows accepted zones, preserving the lamp, hush and mute envelopes', async () => {
  const oscillators = [];
  let clock;
  const param = () => ({
    value: 0, targets: [],
    setTargetAtTime(...args) { this.targets.push(args); },
    cancelScheduledValues(time) { this.targets = this.targets.filter(([, at]) => at < time); },
  });
  const node = props => ({...props, connect(target) { this.next = target; return target; }});
  globalThis.AudioContext = class {
    state = 'running';
    currentTime = 1;
    sampleRate = 8000;
    destination = {};
    constructor() { clock = this; }
    createGain() { return node({gain: param()}); }
    createBiquadFilter() { return node({frequency: param()}); }
    createOscillator() {
      const tone = node({frequency: param(), start() {}});
      oscillators.push(tone);
      return tone;
    }
    createBuffer(_, length) { return {getChannelData: () => new Float32Array(length)}; }
  };
  let audio;
  try {
    audio = await import('../school-audio.js');
    const {setSchoolAcoustics, setCorridorLampLoss, setSchoolAudio, unlockSchoolAudio, hushBallast} = audio;
    setSchoolAcoustics(true); // pre-unlock legacy room
    setCorridorLampLoss(.5);
    assert.equal(clock, undefined, 'probing a room cannot start audio');
    unlockSchoolAudio();
    const carrier = oscillators.find(tone => tone.type === 'triangle');
    const lamp = carrier.next, filter = lamp.next, texture = filter.next, hush = texture.next;
    const ambience = hush.next, master = ambience.next;
    assert.equal(filter.type, 'lowpass');
    assert.equal(filter.frequency.value, 275);
    assert.equal(texture.gain.value, .88 * .88);
    assert.equal(lamp.gain.value, .021 * .85);
    assert.equal(master.gain.value, 0);
    setSchoolAcoustics('room');
    assert.deepEqual(texture.gain.targets, [], 'legacy and named room share one profile');
    setSchoolAudio(true);
    setCorridorLampLoss(0);
    assert.deepEqual(filter.frequency.targets.at(-1), [390, 1, .14]);
    clock.currentTime = 2;
    setSchoolAcoustics('gym');
    assert.deepEqual(texture.gain.targets.at(-1), [.88 * .83, 2, .38]);
    assert.deepEqual(filter.frequency.targets.at(-1), [630, 2, .38]);
    clock.currentTime = 2.1;
    setCorridorLampLoss(1);
    hushBallast();
    assert.deepEqual(filter.frequency.targets.at(-1), [160, 2.1, .14]);
    clock.currentTime = 2.2;
    setSchoolAcoustics('atrium');
    assert.deepEqual(filter.frequency.targets.at(-1), [160, 2.2, .38], 'zone cannot relight a dark lamp');
    assert.deepEqual(texture.gain.targets.at(-1), [.88 * .74, 2.2, .38]);
    assert.deepEqual(lamp.gain.targets.at(-1), [.021 * .7, 2.1, .16]);
    assert.deepEqual(hush.gain.targets, [[.12, 2.1, .025], [1, 2.1 + .32, .17]]);
    setCorridorLampLoss(0);
    assert.deepEqual(filter.frequency.targets.at(-1), [270, 2.2, .14], 'restore the new room at the outage rate');
    assert.deepEqual(lamp.gain.targets.at(-1), [.021, 2.2, .16]);
    clock.currentTime = 4;
    setSchoolAcoustics('corridor');
    const changes = texture.gain.targets.length;
    clock.currentTime = 5;
    for (const zone of ['corridor', 'stairs', 'open', false, 'unknown', 'constructor']) setSchoolAcoustics(zone);
    assert.equal(texture.gain.targets.length, changes, 'unchanged voicing cannot keep restarting the fade');
    assert.deepEqual(texture.gain.targets.at(-1), [.88, 4, .38]);
    assert.deepEqual(filter.frequency.targets.at(-1), [820, 4, .38]);
    assert.deepEqual(ambience.gain.targets, []);
    assert.deepEqual(master.gain.targets, [[.72, 1, .08]]);
    assert.deepEqual(oscillators.map(tone => tone.frequency.value), [100, 200.6, .078, .113]);
    assert.ok(oscillators.every(tone => !tone.frequency.targets.length), 'no new notes or pitch bends');
    audio.setClassroomUnlit(true);
    assert.deepEqual(lamp.gain.targets.at(-1), [0, 5, .085]);
    const count = lamp.gain.targets.length;
    clock.currentTime = 5.5;
    audio.setClassroomUnlit(true);
    assert.equal(lamp.gain.targets.length, count, 'listener updates do not renew a fade');
    setCorridorLampLoss(.5);
    assert.equal(lamp.gain.targets.at(-1)[0], 0, 'no light through a muted local circuit');
    audio.setClassroomUnlit(false);
    assert.deepEqual(lamp.gain.targets.at(-1), [.021 * .85, 5.5, .14]);
    assert.deepEqual(ambience.gain.targets, []);
    assert.deepEqual(master.gain.targets, [[.72, 1, .08]]);
    audio.setCoverAudio(true);
    const closedEvents = master.gain.targets.length;
    assert.deepEqual(master.gain.targets.at(-1), [.49, 5.5, .12]);
    clock.currentTime = 5.6;
    audio.setCoverAudio(true);
    assert.equal(master.gain.targets.length, closedEvents, 'one fade per acoustic seal change');
    audio.setCoverAudio(false);
    assert.deepEqual(master.gain.targets.at(-1), [.72, 5.6, .12]);
    setSchoolAudio(false);
    setSchoolAcoustics('room');
    assert.deepEqual(master.gain.targets.at(-1), [0, 5.6, .08]);
  } finally {
    audio?.setSchoolAudio(false);
    delete globalThis.AudioContext;
  }
});
