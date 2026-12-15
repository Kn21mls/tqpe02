import assert from 'node:assert/strict';
import test from 'node:test';
import {Group, Scene, Vector3} from 'three';
import {createHuntSession} from '../hunt.js';
import {createHuntAudio, networkHuntSignal, soloHuntSignal} from '../hunt-audio.js';

function sound() {
  const param = () => ({value:0, ramps:[],
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { this.ramps.push(v); },
    exponentialRampToValueAtTime(v) { this.ramps.push(v); },
  });
  const output = {}, nodes = [], sources = [], peaks = [];
  let active = true, intensity = 1;
  const node = extra => {
    const n = {...extra, connect(to) { this.target = to; return to; }, disconnect() { this.target = null; }};
    nodes.push(n);
    return n;
  };
  const source = () => node({frequency:param(), playbackRate:param(),
    start(now) {
      this.startAt = now;
      const volume = this.target.gain ? this.target : this.target.target;
      assert.equal(volume.target, output);
      peaks.push(Math.max(...volume.gain.ramps));
      sources.push(this);
    },
    stop(t) { this.stopAt = t ?? context.currentTime; },
  });
  const context = {currentTime:0, createBuffer: (_, n) => {
    const samples = new Float32Array(n);
    return {getChannelData: () => samples};
  },
    createGain: () => node({gain:param()}), createBiquadFilter: () => node({frequency:param(), Q:param()}),
    createBufferSource:source, createOscillator:source};
  const audio = createHuntAudio({
    output: key => { assert.equal(key, 'threat'); return active ? {context, destination:output} : null; },
    intensity: () => intensity, random: () => .5,
  });
  function tick(signal, seconds = .05, gentle) {
    context.currentTime += seconds;
    for (const v of sources) if (v.stopAt <= context.currentTime) v.onended?.();
    audio.update(signal, gentle);
    assert(sources.filter(s => s.onended).length <= 3);
  }
  return {audio, tick, nodes, sources, peaks, mute() { active = false; },
    unmute() { active = true; }, calm() { intensity = 0; }};
}

test('the real Hunt AI drives detection, pursuit, loss, search and return to silence', () => {
  const point = z => ({position:new Vector3(0, 0, z), links:[]});
  const home = point(0), seen = point(-8);
  const arena = {first:home, hunterStart:home, taskNodes:[seen],
    nearestNode:p => p.z < -4 ? seen : home, clearStep:() => true, route:() => []};
  let barrier = true;
  const session = createHuntSession({scene:new Scene(), arena, headStart:0, random:() => .5,
    hit:() => barrier ? {distance:2} : null, monitor:{root:new Group(), walk(){},dispose(){}}});
  const player = new Vector3(0, 1.62, -8);
  const s = sound();
  function run(frames, hidden = false) {
    for (let i = 0; i < frames; i++) {
      session.update(.05, .05, player, 1.62, 0, 0, hidden);
      s.tick(soloHuntSignal(session, ''));
    }
  }
  run(90);
  assert.equal(session.mode, 'patrol');
  assert.equal(s.sources.length, 0);
  barrier = false;
  run(40);
  assert.equal(session.mode, 'chase');
  assert(s.sources.length >= 3);
  run(43, true);
  assert.equal(session.mode, 'search');
  const chase = s.sources.length;
  run(124, true);
  assert.equal(session.mode, 'patrol');
  assert.equal(s.sources.length, chase + 1, 'one breath, not a loop');
  const count = s.sources.length;
  run(300, true);
  assert.equal(s.sources.length, count);
  assert(s.nodes.every(n => !n.target));
  session.dispose();
});

test('no stingers on late join/resume or under calm; near steps affect only pursuit pulses', () => {
  const a = sound(), b = sound();
  for (const s of [a,b]) s.tick('chase');
  assert.equal(a.sources.length, 0);
  a.audio.nearStep();
  for (const s of [a,b]) s.tick('chase', .3);
  assert(a.peaks[0] > b.peaks[0]);
  a.tick('chase', 12);
  assert.equal(a.sources.length, 2, 'no backlog of missed pulses');
  a.mute(); a.tick('chase');
  assert(a.nodes.every(n => !n.target));
  a.unmute(); a.tick('chase');
  assert.equal(a.sources.length, 2);
  a.tick('chase', .37);
  a.calm(); a.tick('chase', .04);
  assert(a.nodes.every(n => !n.target));
  a.tick('chase', 5);
  assert.equal(a.sources.length, 3);
  const c = sound();
  c.tick('quiet'); c.tick('chase', .1, true);
  assert.equal(c.sources.length, 0);
  c.tick('chase', .3, true);
  c.tick('caught', .1, true);
  assert.equal(c.sources.length, 1);
  assert(c.peaks[0] < b.peaks[0] * .33);
});

test('network authority: no pose inference, catch replay or chases guessed from marks', () => {
  const game = {phase:'round', role:'student', get heard(){assert.fail('private clues');},
    get nearby(){assert.fail('proximity');}, get hunter(){assert.fail('hunter pose');}};
  const cue = () => networkHuntSignal(game, false);
  assert.equal(cue(), 'quiet');
  game.marked = [2,3,4]; assert.equal(cue(), 'marked');
  const s = sound();
  s.tick(cue()); game.capture = {at:5}; s.tick(cue());
  assert.equal(cue(), 'caught');
  game.phase = 'final'; game.winner = 'monster'; game.capture = null;
  s.tick(networkHuntSignal(game, true), .9);
  assert.equal(s.sources.length, 1);
  assert.equal(cue(), 'lost');
  game.winner = 'students'; assert.equal(cue(), 'won');
  game.role = 'monitor'; assert.equal(cue(), 'lost');
  game.phase = 'round'; game.attackAt = 0;
  assert.equal(cue(), 'strike');
  game.role = 'spectator'; assert.equal(cue(), null);
  game.role = 'monitor'; game.phase = 'prep'; assert.equal(cue(), null);
  assert.equal(networkHuntSignal(null), null);
  assert.equal(soloHuntSignal({capturing:true}, ''), 'caught');
  assert.equal(soloHuntSignal({}, 'caught'), 'caught');
  assert.equal(soloHuntSignal({}, 'survived'), 'won');
  assert.equal(soloHuntSignal({}, 'unfinished'), 'lost');
});

test('rapid changes stay finite, detection has an 8s cooldown, and disposal silences all voices', () => {
  const s = sound();
  s.tick('quiet'); s.tick('chase');
  const rising = () => s.sources.filter(v => v.frequency.value > 200).length;
  assert.equal(rising(), 1);
  for (let i = 0; i < 16; i++) {
    s.tick('search', .15); s.tick('chase', .15);
  }
  assert.equal(rising(), 1);
  s.tick('quiet', 4); s.tick('chase', 2.5);
  assert.equal(rising(), 2);
  s.audio.stop();
  assert(s.peaks.every(g => g > 0 && g <= .155));
  assert(s.nodes.every(n => !n.target));
});

test('pursuit reuses a short bounded two-contact sample and leaves a slot for capture', () => {
  const s = sound();
  s.tick('quiet');
  s.tick('chase');
  s.tick('chase', .73);
  const buffer = s.sources.at(-1).buffer;
  const pcm = buffer.getChannelData(0);
  const peak = (a, b) => Math.max(...pcm.slice(a * 22050, b * 22050).map(Math.abs));
  assert.equal(pcm[0], 0);
  assert.equal(Math.abs(pcm.at(-1)), 0);
  assert(peak(0, .08) < 1 && peak(.12, .19) < peak(0, .08));
  assert(peak(.12, .19) > peak(.09, .115) * 2);
  s.tick('chase', 1);
  assert.equal(s.sources.at(-1).buffer, buffer);
  const before = s.sources.length;
  s.tick('caught');
  assert.equal(s.sources.length, before + 1);
  s.tick('caught', .5);
  assert.equal(s.sources.length, before + 1);
});

test('a distant investigation stays inaudible; sustained alarm leaves room for real steps', () => {
  const s = sound();
  const advance = (signal, seconds) => {
    for (let frame=0; frame<Math.round(seconds*20); frame++) s.tick(signal);
  };
  advance('quiet', 2);
  advance('search', 6);
  assert.equal(s.sources.length, 0, 'no remote investigation signal');
  advance('quiet', 1);
  advance('chase', 5);
  assert.equal(s.sources.length, 5, 'one discovery pair and three contacts');
  advance('chase', 20);
  assert.equal(s.sources.length, 5, 'no sustained heartbeat bed');
  s.audio.nearStep();
  advance('chase', 3);
  assert.equal(s.sources.length, 7, 'new clear close step can renew pressure once');
  s.audio.nearStep();
  advance('chase', 6);
  assert.equal(s.sources.length, 7, 'no catch-up for a step during rest');
  advance('search', 6);
  assert.equal(s.sources.length, 9, 'a breath after pursuit, then return to silence');
  advance('quiet', 12);
  assert.equal(s.sources.length, 9);
  assert(s.nodes.every(node => !node.target));
});
