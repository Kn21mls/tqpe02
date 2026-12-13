import test from 'node:test';
import assert from 'node:assert/strict';
import {createGuideProgress, guideCandidate, guideStorageKey} from '../onboarding.js';
import {createRoomFeedback} from '../room-feedback.js';

test('first-time guide persists only known completed lessons, skip and restart locally', () => {
  const records = new Map();
  const storage = {getItem: key => records.get(key), setItem: (key, value) => records.set(key, value)};
  const guide = createGuideProgress(storage);
  assert.equal(guide.wants('move'), true);
  assert.equal(guide.observe('move'), true);
  assert.equal(guide.observe('move'), false);
  assert.equal(guide.observe('unknown'), false);
  assert.deepEqual(JSON.parse(records.get(guideStorageKey)), {disabled:false, done:['move']});
  assert.equal(createGuideProgress(storage).wants('move'), false);
  guide.skip();
  assert.equal(createGuideProgress(storage).wants('look'), false);
  guide.repeat();
  assert.equal(createGuideProgress(storage).wants('move'), true);
});

test('corrupt or blocked storage cannot break gameplay', () => {
  const guide = createGuideProgress({getItem: () => '{', setItem: () => {throw new Error('blocked');}});
  assert.equal(guide.observe('camera'), true);
  guide.skip();
  guide.repeat();
  assert.equal(guide.wants('camera'), true);
});

test('guide prioritizes real affordances and never overlays generic solo tips in a network match', () => {
  const source = {solo:true, camera:false, context:'door', inventory:true, activities:true, seconds:20};
  assert.equal(guideCandidate(source, () => true), 'door');
  assert.equal(guideCandidate({...source, solo:false}, () => true), '');
  assert.equal(guideCandidate({...source, solo:false, camera:true}, () => true), 'camera');
  const onlyOptional = id => !['move', 'look', 'door'].includes(id);
  assert.equal(guideCandidate({...source, context:'busy'}, onlyOptional), '');
  assert.equal(guideCandidate({...source, context:'', seconds:6}, onlyOptional), '');
  assert.equal(guideCandidate({...source, context:'', seconds:7}, onlyOptional), 'inventory');
  assert.equal(guideCandidate({...source, context:'', inventory:false}, onlyOptional), 'activities');
});

function feedbackFixture() {
  const changes = [];
  const queued = new Set();
  const feedback = createRoomFeedback(() => changes.push(feedback.state), {
    later: fn => (queued.add(fn), fn), cancel: fn => queued.delete(fn),
  });
  const advance = () => { for (const fn of [...queued]) { queued.delete(fn); fn(); } };
  return {feedback, changes, advance};
}

test('round start is pending until actual phase change; duplicate clicks are ignored', () => {
  const {feedback, changes, advance} = feedbackFixture();
  let sent = 0;
  const send = () => (++sent, true);
  const before = {phase:'wait', round:0};
  assert.equal(feedback.start(before, send), true);
  assert.equal(feedback.start(before, send), false);
  feedback.onSnapshot(before);
  assert.equal(feedback.state, 'start-pending');
  assert.equal(sent, 1);
  feedback.onSnapshot({phase:'loading', round:1});
  advance();
  assert.deepEqual(changes, ['start-pending', '']);
});

test('refused and timed-out round requests do not claim success and can be retried', () => {
  const {feedback, advance} = feedbackFixture();
  const game = {phase:'final', round:1};
  assert.equal(feedback.start(game, () => false), false);
  assert.equal(feedback.state, 'start-unavailable');
  assert.equal(feedback.start(game, () => true), true);
  advance();
  assert.equal(feedback.state, 'start-failed');
  assert.equal(feedback.start(game, () => true), true);
  feedback.clear();
  advance();
  assert.equal(feedback.state, '');
});

test('reconnection is only successful when a fresh snapshot arrives', () => {
  const {feedback, changes, advance} = feedbackFixture();
  feedback.reconnecting();
  feedback.reconnecting();
  assert.equal(feedback.start({phase:'wait', round:0}, () => assert.fail('not connected')), false);
  assert.equal(feedback.state, 'reconnecting');
  feedback.onSnapshot({phase:'round', round:2});
  assert.equal(feedback.state, 'reconnected');
  advance();
  assert.deepEqual(changes, ['reconnecting', 'reconnected', '']);
});
