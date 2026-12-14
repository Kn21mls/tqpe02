import test from 'node:test';
import assert from 'node:assert/strict';
import {createMenuOutput} from '../menu-hum.js';
import {readSoundMix, soundFader} from '../sound-mix.js';

function fixture({routable = true} = {}) {
  const gains = [], oscillators = [], transitions = [];
  const param = () => ({
    value: 0, events: [],
    cancelScheduledValues(now) { this.events = this.events.filter(e => e[1] < now); },
    setValueAtTime(value, now) { this.events.push([value, now]); },
    setTargetAtTime(value, now, duration) { this.events.push([value, now, duration]); },
  });
  const node = () => ({connect(to) { this.output = to; return to; }, frequency: param()});
  const source = node();
  const clip = {plays: 0, paused: true,
    pause() { this.paused = true; },
    async play() { ++this.plays; this.paused = false; },
  };
  const context = {
    currentTime: 0, destination: node(), state: 'running',
    createMediaElementSource(media) {
      if (!routable) throw new Error('Unsupported');
      assert.equal(media, clip);
      return source;
    },
    createGain() { const gain = {...node(), gain:param()}; gains.push(gain); return gain; },
    createBiquadFilter: node,
    createOscillator() { return {...node(), start() { oscillators.push(this); }}; },
    // Deliberately lag context.state: fast visibility changes can precede
    // completion of the previous suspend/resume on the audio thread.
    async resume() { transitions.push('resume'); },
    async suspend() { transitions.push('suspend'); },
  };
  const out = createMenuOutput(context, clip);
  const lamp = () => gains.find(g => g !== source.output && g.output === context.destination)?.gain;
  const set = (value, on = true) => out.update(on, readSoundMix(value));
  return {context, lamp, tape:source.output?.gain, out, set, clip, oscillators, transitions};
}

test('menu ballast and tape share the master fader but keep separate channel gains', () => {
  const {context, lamp, tape, out, set, clip} = fixture();
  set({master:60, ambience:55, interface:30});
  assert.deepEqual(lamp().events, [[.03 * (soundFader(60) * soundFader(55)), 0, 1.4]]);
  assert.deepEqual(tape.events, [[.27 * (soundFader(60) * soundFader(30)), 0]]);
  out.click(.86);
  assert.equal(clip.playbackRate, .86);
  assert.equal(clip.plays, 1);
  context.currentTime = 3;
  set({ambience:0});
  assert.equal(lamp().events.at(-1)[0], 0);
  out.click(1);
  assert.equal(clip.plays, 2);
  set({interface:0});
  out.click(.78);
  assert.equal(clip.plays, 2);
  assert.equal(clip.paused, true);
  assert.equal(tape.events.at(-1)[0], 0);
  assert.deepEqual(lamp().events.at(-1), [.03, 3, 1.4]);
  set();
  assert.equal(tape.events.at(-1)[0], .27);
});

test('mute and rapid foreground changes silence both paths and reuse the original graph', () => {
  const {set, out, lamp, tape, oscillators, transitions, clip} = fixture();
  set();
  out.click(1);
  set({master:0});
  out.click(.78);
  assert.equal(clip.plays, 1);
  assert.equal(clip.paused, true);
  assert.equal(lamp().events.at(-1)[0], 0);
  assert.equal(tape.events.at(-1)[0], 0);
  for (let i = 0; i < 5; i++) {
    set({master:50});
    set({master:50}, false);
    out.click(.78);
    assert.equal(clip.plays, 1);
  }
  set();
  assert.deepEqual(transitions, [...Array(6).fill(['resume','suspend']).flat(),'resume']);
  assert.deepEqual(lamp().events, [[0, 0], [.03, 0, 1.4]], 'no old envelope at a frozen audio clock');
  assert.equal(oscillators.length, 4, 'three carriers and one LFO, regardless of screen changes');
});

test('unroutable media fails quiet instead of playing a full-volume element', () => {
  const {set, out, clip, lamp} = fixture({routable:false});
  set({master:20});
  out.click(1);
  assert.equal(clip.plays, 0);
  assert.equal(lamp().events.at(-1)[0], .03 * soundFader(20));
});
