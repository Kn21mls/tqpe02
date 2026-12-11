import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMenuHum, stopMenuHum} from '../menu-hum.js';

function fakeAudio() {
  const param = () => ({value: null, ramps: [], setTargetAtTime(...args) { this.ramps.push(args); }});
  const node = () => ({
    links: [], disconnected: false,
    connect(out) { this.links.push(out); return out; },
    disconnect() { this.disconnected = true; this.links = []; },
  });
  return {
    destination: node(), currentTime: 0,
    createGain: () => ({...node(), gain: param()}),
    createBiquadFilter: () => ({...node(), frequency: param()}),
    createOscillator: () => ({
      ...node(), frequency: param(), start() { this.started = true; },
      stop(at) { this.stopAt = at; },
    }),
  };
}

test('menu hum preserves its settled wobble but the whole signal passes through the fade', () => {
  const audio = fakeAudio();
  const {filter, master, wobble, sources, lfo, lfoGain} = createMenuHum(audio);
  assert.deepEqual(sources.map(({oscillator})=>oscillator.frequency.value), [100,150,300]);
  assert.equal(filter.frequency.value, 520);
  assert.equal(lfo.frequency.value, .18);
  assert.deepEqual(lfoGain.links, [wobble.gain]);
  assert.equal(wobble.gain.value, 1);
  assert.deepEqual(filter.links, [wobble]);
  assert.deepEqual(wobble.links, [master]);
  assert.deepEqual(master.links, [audio.destination]);
  assert.equal(master.gain.value, 0);
  assert.deepEqual(master.gain.ramps, [[.03,0,1.4]]);
  assert.equal(.03 * lfoGain.gain.value, .004);
});

test('rapid off/on stops and detaches only the old hum on the audio clock', () => {
  const audio = fakeAudio();
  const old = createMenuHum(audio);
  audio.currentTime = 6;
  stopMenuHum(audio, old);
  assert.deepEqual(old.master.gain.ramps.at(-1), [0,6,.13]);
  assert.equal(old.lfo.stopAt, 6.8);
  assert(old.sources.every(({oscillator}) => oscillator.stopAt === 6.8));

  audio.currentTime = 6.15;
  const fresh = createMenuHum(audio);
  old.lfo.onended();
  const oldNodes = [old.lfo, old.lfoGain, old.master, old.wobble, old.filter,
    ...old.sources.flatMap(({oscillator,gain}) => [oscillator,gain])];
  assert(oldNodes.every(node => node.disconnected));
  assert(!fresh.master.disconnected && fresh.lfo.stopAt === undefined);
  assert.deepEqual(fresh.master.gain.ramps, [[.03,6.15,1.4]]);
});
