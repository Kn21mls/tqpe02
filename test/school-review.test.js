import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {validateSchoolMap} from '../school-map.js';

const original = JSON.parse(await readFile(new URL('../dist/school-map.json', import.meta.url)));
const anchor = (id, x) => ({id, position: [x, 1.6, 1], direction: [0, 0, -1]});
const review = {
  roomId: 'room.305',
  bounds: {min: [0, 0, 0], max: [10, 3, 10]},
  entry: anchor('entry.305.main', 1),
  seats: Array.from({length: 4}, (_, i) => ({...anchor('seat.305.0' + (i + 1), i + 2), pose: 'sit-chair'})),
  screen: {...anchor('screen.305.board', 6), width: 2, height: 1}
};

test('legacy map remains valid and room 305 can declare review anchors', () => {
  const {operatorsReview, ...legacy} = original;
  assert.equal(validateSchoolMap(legacy), legacy);
  assert.equal(validateSchoolMap({...legacy, operatorsReview: review}).operatorsReview, review);
});

test('review anchors reject missing, duplicated, out-of-bounds and malformed markers', () => {
  assert.throws(() => validateSchoolMap({...original, operatorsReview: null}), /bounds/);
  assert.throws(() => validateSchoolMap({...original, operatorsReview: {...review, seats: review.seats.slice(1)}}), /four seats/);
  assert.throws(() => validateSchoolMap({...original, operatorsReview: {...review, seats: [review.seats[0], ...review.seats]}}), /duplicate/);
  assert.throws(() => validateSchoolMap({...original, operatorsReview: {...review, entry: anchor('entry.305.main', 20)}}), /entry/);
  assert.throws(() => validateSchoolMap({...original, operatorsReview: {...review, screen: {...review.screen, width: -1}}}), /screen/);
});

test('review requires all four stable seat IDs regardless of total seat count', () => {
  const extra = {...anchor('seat.305.05', 7), pose: 'sit-chair'};
  assert.throws(() => validateSchoolMap({...original, operatorsReview: {
    ...review, seats: [...review.seats.slice(0, 3), extra],
  }}), /Missing required seat: seat\.305\.04/);
});

test('review allows extra distinct seats and does not depend on seat order', () => {
  const extra = {...anchor('seat.305.05', 7), pose: 'sit-chair'};
  const expandedReview = {...review, seats: [extra, ...review.seats.toReversed()]};
  assert.equal(validateSchoolMap({...original, operatorsReview: expandedReview}).operatorsReview, expandedReview);
});
