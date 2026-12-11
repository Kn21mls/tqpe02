import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createVoiceBudget} from '../audio-voices.js';

function fixture() {
  const made = [];
  function make() {
    const voice = {
      source: {onended: null, started: 0, stopped: 0, disconnected: 0,
        start() { this.started++; },
        stop() { this.stopped++; },
        disconnect() { this.disconnected++; }},
      other: {disconnected: 0, disconnect() { this.disconnected++; }},
    };
    voice.nodes = [voice.source, voice.other];
    made.push(voice);
    return voice;
  }
  return {make, made};
}

test('drops normal bursts without creating sources; reserves and can reclaim room for cues', () => {
  const {make, made} = fixture();
  const budget = createVoiceBudget(4, 1);
  for (let i = 0; i < 3; i++) assert.equal(budget.play(false, make), true);
  assert.equal(budget.play(false, make), false);
  assert.equal(made.length, 3);
  assert.equal(budget.play(true, make), true);
  const lateOnEnded = made[0].source.onended;
  assert.equal(budget.play(true, make), true);
  lateOnEnded();
  assert.equal(made[0].source.stopped, 1);
  assert.equal(made[0].source.disconnected, 1);
  assert.equal(made[0].other.disconnected, 1);
  assert.equal(made[1].source.stopped, 0);
  assert.equal(made[3].source.stopped, 0);
  assert.equal(made[4].source.started, 1);
});

test('ended samples release the slot and mute disconnects every remaining voice once', () => {
  const {make, made} = fixture();
  const budget = createVoiceBudget(2, 1);
  budget.play(false, make);
  made[0].source.onended();
  assert.equal(made[0].source.stopped, 0);
  assert.equal(made[0].other.disconnected, 1);
  assert.equal(budget.play(false, make), true);
  assert.equal(budget.play(true, make), true);
  budget.clear();
  budget.clear();
  for (const voice of made.slice(1)) {
    assert.equal(voice.source.stopped, 1);
    assert.equal(voice.source.onended, null);
    assert.equal(voice.other.disconnected, 1);
  }
  assert.equal(budget.play(true, make), true);
});

test('a full pool of essential cues does not thrash them', () => {
  const {make, made} = fixture();
  const budget = createVoiceBudget(2, 1);
  assert.equal(budget.play(true, make), true);
  assert.equal(budget.play(true, make), true);
  assert.equal(budget.play(true, make), false);
  assert.equal(budget.play(false, make), false);
  assert.equal(made.length, 2);
});
