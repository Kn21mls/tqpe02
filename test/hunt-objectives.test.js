import test from 'node:test';
import assert from 'node:assert/strict';
import {huntObjective, solvesHuntObjective, toggleCircuit, withinVoltage} from '../hunt-objectives.js';

test('a seeded three-station route has every objective and reachable circuits', () => {
  for (let seed = 0; seed < 64; seed++) {
    const tasks = [0, 1, 2].map(index => huntObjective(seed, index));
    assert.equal(new Set(tasks.map(task => task.kind)).size, 3);
    for (const [index, task] of tasks.entries()) {
      assert.deepEqual(task, huntObjective(seed, index));
      assert.equal(solvesHuntObjective(task, []), false);
      assert.equal(solvesHuntObjective(task, [4]), false);
      assert.equal(solvesHuntObjective(task, Array(13).fill(1)), false);
      if (task.kind === 'balance') {
        const solutions = [];
        for (let mask = 1; mask <= 7; mask++) {
          const presses = [1, 2, 3].filter(n => mask & (1 << (n - 1)));
          if (solvesHuntObjective(task, presses)) solutions.push(presses);
        }
        assert.equal(solutions.length, 1);
        assert.equal(solutions[0].reduce(toggleCircuit, task.initial), task.target);
      }
      if (task.kind === 'diagnose') {
        const bad = task.readings.map((reading, i) => withinVoltage(reading) ? 0 : i + 1).filter(Boolean);
        assert.equal(bad.length, 1);
        assert.equal(solvesHuntObjective(task, bad), true);
        assert.equal(solvesHuntObjective(task, [bad[0], bad[0]]), false);
      }
    }
    assert.notEqual(tasks[0].kind, huntObjective(seed + 1, 0).kind);
    assert.equal(huntObjective(seed, 0, false).kind, 'sequence');
  }
});
