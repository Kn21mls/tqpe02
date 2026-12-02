import assert from 'node:assert/strict';
import test from 'node:test';
import {Scene} from 'three';
import {createRemoteStudents} from '../remote-students.js';
import {createPoseTrack, createSnapshotClock} from '../remote-timing.js';

test('continuous remote movement stays smooth through bunched snapshots', () => {
  const delays = [8, 22, 68, 12, 19, 76, 35, 10];
  const track = createPoseTrack();
  const clock = createSnapshotClock();
  const sample = [0, 0, 0, 0];
  const gaps = [];
  const speedErrors = [];
  let deliveredAt = -1;
  const deliveries = Array.from({length: 120}, (_, index) => {
    const serverTime = index * 50;
    deliveredAt = Math.max(deliveredAt + 1, serverTime + delays[index % delays.length]);
    return {serverTime, deliveredAt};
  });
  let index = 0;
  let previousX = 0;
  for (let now = 0; now < 6000; now += 1000 / 60) {
    while (deliveries[index]?.deliveredAt <= now) {
      const {serverTime, deliveredAt} = deliveries[index++];
      clock.receive(serverTime, deliveredAt);
      track.push(serverTime, [serverTime * .004, 0, 0, 0]);
    }
    track.sample(clock.at(now), sample);
    assert.ok(sample[0] >= previousX, 'remote movement never runs backward');
    if (now > 1600) {
      speedErrors.push(Math.abs((sample[0] - previousX) * 60 - 4));
      gaps.push(now - sample[0] * 250);
    }
    previousX = sample[0];
  }
  const percentile95 = values => values.sort((a, b) => a - b)[Math.floor(values.length * .95)];
  assert.ok(percentile95(speedErrors) < .8, 'rendered speed stays within .8 m/s of 4 m/s');
  assert.ok(percentile95(gaps) < 185, 'the visual buffer stays below 185 ms including delivery');
});

test('remote rotation takes the short path and a respawn discards old positions', () => {
  const track = createPoseTrack();
  const pose = [0, 0, 0, 0];
  track.push(0, [0, 0, 0, 3.1]);
  track.push(50, [1, 0, 0, -3.1]);
  track.sample(25, pose);
  assert.equal(pose[0], .5);
  assert.ok(Math.abs(pose[3] - Math.PI) < .001);
  assert.equal(track.push(100, [20, 0, 0, 0]), true);
  track.sample(60, pose);
  assert.equal(pose[0], 20);
});

test('a player hidden by the server disappears immediately and comes back at the new position', () => {
  const scene = new Scene();
  const students = createRemoteStudents(scene);
  const player = {id: 'aa12', role: 'hider', pose: [1, 0, 0, 0]};
  try {
    students.sync([player], 'self', 0, 10);
    assert.equal(students.positionOf(player.id).x, 1);
    students.sync([{...player, pose: null}], 'self', 50, 60);
    assert.equal(students.positionOf(player.id), undefined);
    students.sync([{...player, pose: [5, 0, 0, 0]}], 'self', 100, 110);
    students.update(1 / 60, 120);
    assert.equal(students.positionOf(player.id).x, 5);
  } finally {
    students.dispose();
  }
});
