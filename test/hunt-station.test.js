import test from 'node:test';
import assert from 'node:assert/strict';
import {huntObjective, solvesHuntObjective} from '../hunt-objectives.js';
import {stationTask, stationStep, openStation, stationReadout} from '../hunt-station.js';

const keys = [1, 2, 3];
function solution(task) {
  if (task.kind === 'sequence') return task.sequence;
  if (task.kind === 'diagnose') return [task.choices.findIndex(row => row.join() === task.sample.slice().reverse().join()) + 1];
  for (let mask = 1; mask <= 7; ++mask) {
    const presses = keys.filter(key => mask & 1 << (key - 1));
    if (solvesHuntObjective(task, presses)) return presses;
  }
  assert.fail('unreachable lights');
}

test('Solo and LAN use the same reachable, non-trivial checkpoints across 256 seeds', () => {
  const varieties = new Map(['sequence','balance','diagnose'].map(key => [key, new Set()]));
  const answers = new Set();
  for (let seed = 0; seed < 256; ++seed) {
    const kinds = new Set();
    for (let index = 0; index < 3; index++) {
      const first = stationTask(seed, index);
      kinds.add(first.kind);
      let state = openStation(first, 0);
      let previous;
      for (let stage = 0; stage < first.stages; ++stage) {
        const task = stationTask(seed, index, stage);
        assert.deepEqual(task, stationTask(seed, index, stage));
        const answer = solution(task);
        assert.notDeepEqual(previous, answer);
        previous = answer;
        const shape = task.sequence ?? task.sample ?? [task.initial];
        varieties.get(task.kind).add(shape.join());
        if (task.kind === 'diagnose') {
          assert.equal(new Set(task.choices.map(row => row.join())).size, 3);
          answers.add(answer[0]);
        } else assert.ok(answer.length >= 2);
        for (const input of answer) {
          const revision = state.revision;
          assert.equal(stationStep(task, state, input, state.readyAt-1), null);
          state = stationStep(task, state, input, state.readyAt);
          assert.equal(state.revision, revision + 1);
          assert.equal(state.miss, false);
        }
        assert.equal(state.stage, stage + 1);
        if (stage + 1 === first.stages) assert.equal(stationStep(task, state, 2, state.readyAt), null);
      }
    }
    assert.equal(kinds.size, 3);
  }
  assert.equal(varieties.get('sequence').size >= 6, true);
  assert.equal(varieties.get('diagnose').size, 6);
  assert.equal(varieties.get('balance').size, 4);
  assert.equal(answers.size, 3);
});

test('Echo hides its answer, can be replayed, and a mistake retains cleared stages but delays the retry', () => {
  const task = stationTask(0, 0);
  let state = openStation(task, 100);
  const study = stationReadout(task, state, 'ru', 100);
  assert.match(study.title, /Эхо/);
  assert.equal(study.disabled, true);
  assert.equal(stationReadout(task, state, 'en', state.readyAt).reveal, true);
  assert.notEqual(stationReadout(task, state, 'en', state.readyAt).code, study.code);
  assert.equal(stationReadout(task, state, 'ru', state.readyAt, true).code, study.code);
  for (const bad of [null, [], '1', 0, 4, 1.2, {}, undefined]) {
    assert.equal(stationStep(task, state, bad, state.readyAt), null);
  }
  for (const input of task.sequence) state = stationStep(task, state, input, state.readyAt);
  const second = stationTask(0, 0, state.stage);
  const previous = state.readyAt;
  state = stationStep(second, state, second.sequence[0] % 3 + 1, previous);
  assert.equal(state.stage, 1);
  assert.equal(state.miss, true);
  assert.deepEqual(state.inputs, []);
  assert.match(stationReadout(second, state, 'en', previous).status, /noise/);
  assert.ok(state.readyAt - previous > 1000);
});

test('Lights has a bounded retry after 12 unsolved moves, with no permanent lockout', () => {
  const task = stationTask(0, 1);
  let state = openStation(task, 100);
  for (let i = 0; i < 12; ++i) state = stationStep(task, state, 1, state.readyAt);
  assert.equal(state.miss, true);
  assert.equal(state.inputs.length, 0);
  for (const input of solution(task)) state = stationStep(task, state, input, state.readyAt);
  assert.equal(state.stage, 1);
});

test('Abstract display maps all v1 and mixed keys back to accepted legacy answers', () => {
  for (let round = 1; round <= 50; ++round) for (let index = 0; index < 8; ++index) {
    for (const varied of [true, false]) {
      const legacy = huntObjective(round, index, varied);
      const task = stationTask(round, index, 0, legacy);
      const answer = solution(task);
      assert.equal(solvesHuntObjective(legacy, answer), true);
      assert.equal(task.stages, 1);
      let state = openStation(task, 0);
      for (const input of answer) state = stationStep(task, state, input, state.readyAt);
      assert.equal(state.stage, 1);
      for (const lang of ['ru', 'en']) {
        const view = stationReadout(task, openStation(task, 0), lang, 2000);
        assert.doesNotMatch(JSON.stringify(view), /210|250|volt|напряж/i);
      }
    }
  }
});
