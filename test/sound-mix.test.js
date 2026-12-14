import assert from 'node:assert/strict';
import test from 'node:test';
import {readSoundMix,soundFader} from '../sound-mix.js';

test('local sound settings clamp finite numbers and ignore unsupported channels', () => {
  assert.deepEqual(readSoundMix({master:128,ambience:-4,effects:40.9,interface:'80',threat:NaN,intensity:0,voice:1}), {
    master:100,ambience:0,effects:41,interface:100,threat:76,intensity:0,
  });
  assert.equal(soundFader(100),1);
  assert.equal(soundFader(0),0);
  assert.ok(soundFader(50)>0 && soundFader(50)<.5);
});

test('game mixer routes categories separately, remembers levels before unlock and honors master mute', async () => {
  const gains=[], wires=[];
  const param = () => ({value:0, changes:[],cancelScheduledValues() {},setTargetAtTime(value) { this.value=value; this.changes.push(value); }});
  const make = () => ({connect(to) {wires.push([this,to]);return to;},frequency:param(),gain:param(),start() {}});
  let contexts=0;
  globalThis.AudioContext=class {
    constructor(){contexts++;}
    sampleRate=8000;state='running';currentTime=10;destination={};
    createGain(){const node=make();gains.push(node);return node;}
    createBiquadFilter(){return make();}
    createOscillator(){return make();}
    createBuffer(_,length){return {getChannelData:()=>new Float32Array(length)};}
  };
  try {
    const api=await import('../school-audio.js');
    api.setSchoolAudioMix({master:50,ambience:40,threat:30,intensity:0});
    assert.equal(contexts,0);
    api.setSchoolAudio(true);
    assert.equal(api.schoolAudioOutput(),null);
    api.unlockSchoolAudio();
    assert.equal(contexts,1);
    assert.equal(gains[0].gain.value,.72*soundFader(50));
    const threat = api.schoolAudioOutput().destination;
    const effects = api.schoolAudioOutput('effects').destination;
    const ambience = api.schoolAudioOutput('ambience').destination;
    const iface = api.schoolAudioOutput('interface').destination;
    assert.notEqual(threat,effects);assert.notEqual(ambience,iface);
    assert.equal(threat.gain.value,soundFader(30));
    assert.equal(ambience.gain.value,soundFader(40));
    assert.ok([threat,effects,ambience,iface].every(n=>wires.some(([from,to])=>from===n&&to===gains[0])));
    assert.equal(api.schoolAudioHorrorIntensity(),0);
    api.setSchoolAudioMix({master:0,threat:100});
    assert.equal(api.schoolAudioOutput(),null,"master zero cannot schedule a voice during clock suspension");
    assert.equal(gains[0].gain.value,0);
    assert.equal(threat.gain.value,1);
    api.setSchoolAudio(false);
    assert.equal(api.schoolAudioOutput(),null);
    api.setSchoolAudio(true);
    assert.equal(gains[0].gain.value,0,'enable still obeys saved mixer mute');
  } finally {delete globalThis.AudioContext;}
});
