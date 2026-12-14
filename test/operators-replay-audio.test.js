import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOperatorsReplayAudio} from '../operators-replay-audio.js';

const view = {clip: 1, at: 1000, by: 'alex'};
const clip = {id: 1, duration: 1200, events: [
  {at: 110, kind: 'creature', position: [99, 7, 31]},
  {at: 350, kind: 'door', position: [0, 1, -5]},
  {at: 760, kind: 'stunt', position: [0, 2, -2]},
  {at: 840, kind: 'comedy', position: [0, 1, -6]},
]};

test('emits local transport once, crosses only factual playable events and naturally ends', () => {
  const audio = createOperatorsReplayAudio();
  audio.observe(view, 600);
  assert.equal(audio.advance(clip, null, 600), undefined);
  assert.equal(audio.advance(clip, 4, 1004), 'review-start');
  audio.observe(view, 1050); // duplicate snapshot cannot arm a new cue
  const heard = [];
  for (let at = 20; at <= 1220; at += 20) {
    const output = audio.advance(clip, at, 1000 + at);
    if (output) heard.push([at, output]);
  }
  assert.deepEqual(heard, [[360,'review-door'], [760,'review-landing'], [1200,'review-end']]);
});

test('late joins, late asset arrivals and offset clips do not catch up old events', () => {
  const audio = createOperatorsReplayAudio();
  audio.observe(view, 1050);
  assert.equal(audio.advance(clip, 65, 1065), undefined);
  assert.equal(audio.advance(clip, 200, 1200), undefined);
  assert.equal(audio.advance(clip, 360, 1360), 'review-door');
  audio.observe({...view, at:3000}, 2700);
  assert.equal(audio.advance(clip, 650, 3650), undefined, 'late asset must not emit start');
  assert.equal(audio.advance(clip, 760, 3760), 'review-landing');
  audio.observe({...view, at:5000, offset:650}, 4650);
  assert.equal(audio.advance(clip, 655, 5005), 'review-start');
  assert.equal(audio.advance(clip, 760, 5110), undefined, 'recent transport suppresses immediate effects');
});

test('skips catch-ups, does not rewind event cursors, and drops all hidden intervals', () => {
  const audio = createOperatorsReplayAudio();
  audio.observe(view, 0);
  assert.equal(audio.advance(clip, 0, 1000), 'review-start');
  assert.equal(audio.advance(clip, 200, 1200), undefined);
  assert.equal(audio.advance(clip, 410, 1220), undefined, 'clock catch-up is faster than wall time');
  assert.equal(audio.advance(clip, 340, 1270), undefined);
  assert.equal(audio.advance(clip, 380, 1350), undefined, 'backwards jitter never rewinds cursor');
  assert.equal(audio.advance(clip, 540, 1410), undefined);
  audio.silence(); // visibility changed; there may be no scheduled hidden draw
  assert.equal(audio.advance(clip, 765, 1635), undefined);
  assert.equal(audio.advance(clip, 1160, 2020, false), undefined);
  assert.equal(audio.advance(clip, 1200, 2060), undefined, 'hidden-tail return does not eject');
  assert.equal(audio.advance(clip, 1220, 2080), undefined, 'final frame is never emitted twice');
});

test('duet transitions, interrupted takes and untrusted event names fail quiet', () => {
  const audio = createOperatorsReplayAudio();
  const one = {...clip, duration:500, events:[{at:340, kind:'__proto__'},{at:350, kind:'anomaly'}]};
  audio.observe({...view, cut:1}, 100);
  assert.equal(audio.advance(one, 0, 1000), 'review-start');
  for (let at = 100; at <= 500; at += 100) assert.equal(audio.advance(one, at, 1000 + at), undefined);
  audio.observe({...view, at:5000, clip:2, cut:2}, 4500);
  const two = {...one, id:2};
  assert.equal(audio.advance(two, 0, 5000), undefined, 'cut 2 cannot emit another transport start');
  assert.equal(audio.advance(two, 300, 5300), undefined);
  assert.equal(audio.advance(two, 420, 5420), undefined);
  assert.equal(audio.advance(two, 500, 5500), 'review-end');
  audio.observe({...view, at:7000}, 6800);
  assert.equal(audio.advance({...clip, id:2}, 100, 7100), undefined, 'unrelated clip cannot emit transport');
  audio.clear();
  assert.equal(audio.advance(clip, 500, 7500), undefined, 'leaving review cancels the track');
});
