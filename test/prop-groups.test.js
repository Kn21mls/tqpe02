import assert from 'node:assert/strict';
import test from 'node:test';
import {groupPieces} from '../prop-groups.js';

const box = (x, y, z, w, h, d) => ({min: {x, y, z}, max: {x: x + w, y: y + h, z: z + d}});
const part = (id, kind, family, b) => ({id, kind, family, box: b});
const limits = () => ({min: .1, max: 2.4});

test('seat and back of one chair, and its steel frame, become one piece', () => {
  const {pieces, rejected} = groupPieces([
    part('seat', 'prop', 'chair', box(0, .45, 0, .5, .04, .5)),
    part('back', 'prop', 'chair', box(0, .49, .46, .5, .4, .04)),
    part('frame', 'hardware', 'steel', box(0, 0, 0, .5, .46, .5)),
    part('railing', 'hardware', 'steel', box(-5, 0, 3, 9, 1, .05)),
  ], {limits});
  assert.equal(pieces.length, 1);
  assert.deepEqual(pieces[0].parts.sort(), ['back', 'seat']);
  assert.deepEqual(pieces[0].hardware, ['frame']);
  assert.equal(rejected.length, 0);
});

test('two chairs a hand apart are two pieces, each with its own legs', () => {
  const {pieces} = groupPieces([
    part('s1', 'prop', 'chair', box(0, .45, 0, .5, .04, .5)),
    part('s2', 'prop', 'chair', box(.8, .45, 0, .5, .04, .5)),
    part('l1', 'hardware', 'steel', box(0, 0, 0, .5, .46, .5)),
    part('l2', 'hardware', 'steel', box(.8, 0, 0, .5, .46, .5)),
  ], {limits});
  assert.equal(pieces.length, 2);
  assert.ok(pieces.every(piece => piece.parts.length === 1 && piece.hardware.length === 1));
});

test('a seat and its base become one piece with their legs; a frame between different kinds leaves both static', () => {
  const joined = groupPieces([
    part('seat', 'prop', 'chair', box(0, .45, 0, .5, .04, .5)),
    part('base', 'prop', 'chair', box(.1, .1, .1, .29, .35, .29)),
    part('leg1', 'hardware', 'steel', box(.05, 0, .05, .04, .12, .04)),
    part('leg2', 'hardware', 'steel', box(.4, 0, .4, .04, .12, .04)),
    part('brace', 'hardware', 'steel', box(.2, .1, .2, .04, .12, .04)),
  ], {limits});
  assert.equal(joined.pieces.length, 1);
  assert.deepEqual(joined.pieces[0].parts.sort(), ['base', 'seat']);
  assert.equal(joined.pieces[0].hardware.length, 3);
  const mixed = groupPieces([
    part('top', 'prop', 'desk', box(0, .7, 0, .6, .04, .6)),
    part('seat', 'prop', 'chair', box(.7, .65, 0, .5, .04, .5)),
    part('rail', 'hardware', 'steel', box(.5, .3, .1, .25, .4, .1)),
  ], {limits});
  assert.equal(mixed.pieces.length, 0);
  assert.deepEqual(mixed.rejected.map(item => item.reason), ['shared', 'shared']);
  const chain = groupPieces(Array.from({length: 6}, (_, i) => part('d' + i, 'prop', 'desk', box(i * .6, .7, 0, .62, .04, .6))), {limits});
  assert.equal(chain.pieces.length, 0);
  assert.equal(chain.rejected[0].reason, 'large');
});

test('parts of different families never merge, even when they overlap (a chair under a desk)', () => {
  const {pieces} = groupPieces([
    part('top', 'prop', 'desk', box(0, .7, 0, 1.2, .04, .6)),
    part('deskleg1', 'hardware', 'steel', box(0, 0, 0, .04, .72, .04)),
    part('deskleg2', 'hardware', 'steel', box(1.16, 0, .56, .04, .72, .04)),
    part('seat', 'prop', 'chair', box(.3, .45, .1, .45, .04, .45)),
    part('chairleg1', 'hardware', 'steel', box(.3, 0, .1, .04, .46, .04)),
    part('chairleg2', 'hardware', 'steel', box(.71, 0, .51, .04, .46, .04)),
  ], {limits});
  assert.equal(pieces.length, 2, 'each piece keeps its own parts');
  assert.deepEqual(pieces.map(piece => piece.parts.length + piece.hardware.length).sort(), [3, 3]);
});

test('a sofa of five touching parts is one piece', () => {
  const {pieces} = groupPieces([
    part('base', 'prop', 'sofa', box(0, 0, 0, 1.8, .2, .8)),
    part('cushion1', 'prop', 'sofa', box(0, .2, 0, .9, .15, .7)),
    part('cushion2', 'prop', 'sofa', box(.9, .2, 0, .9, .15, .7)),
    part('armL', 'prop', 'sofa', box(-.1, .2, 0, .1, .5, .8)),
    part('armR', 'prop', 'sofa', box(1.8, .2, 0, .1, .5, .8)),
  ], {limits: () => ({min: .3, max: 3.2})});
  assert.equal(pieces.length, 1);
  assert.equal(pieces[0].parts.length, 5);
});

test('incomplete or joined pieces stay static even if they pass the old size checks', () => {
  const {pieces, rejected} = groupPieces([
    part('short-seat', 'prop', 'chair', box(0, .3, 0, .42, .30, .42)),
    part('long-seat', 'prop', 'chair', box(2, .1, 0, 1.05, .8, .42)),
    part('chair', 'prop', 'chair', box(4, .1, 0, .42, .82, .42)),
  ], {limits: () => ({min: .28, max: 1.4, minHeight: .61, minFootprint: .28, maxSpan: .8})});
  assert.deepEqual(pieces.map(piece => piece.parts), [['chair']]);
  assert.deepEqual(rejected.map(({reason}) => reason), ['incomplete', 'incomplete']);
});
