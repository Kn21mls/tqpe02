import assert from 'node:assert/strict';
import {test} from 'node:test';
import {soloLid, soloPanelObjective, leaveRepairOnMovement, repairExitText} from '../hunt-decision.js';
import {resolve, setBinding, resetBindings} from '../key-bindings.js';
import {panelContactPCM} from '../panel-contact-foley.js';

test('a gentle grip takes longer in exchange for a shorter hearing range', () => {
  assert.deepEqual(soloLid(false), {seconds: 2, radius: 8});
  assert.deepEqual(soloLid(true), {seconds: 3.2, radius: 3});
});

test('leaving the Solo panel preserves just this station’s sequence for this match', () => {
  const session = {}, station = soloPanelObjective(session, 0, () => 0);
  assert.equal(station.kind, 'sequence');
  assert.equal(soloPanelObjective(session, 0, () => assert.fail('no reroll')), station);
  assert.notDeepEqual(soloPanelObjective(session, 1, () => .5), station);
  assert.notDeepEqual(soloPanelObjective({}, 0, () => .9), station);
});

test('an explicit movement intention may leave a live panel; switching, held keys and focus do not', () => {
  try {
    setBinding('back','KeyZ');
    const intent = (code, more = {}) => leaveRepairOnMovement({key:'z', ...more}, resolve(code));
    assert.equal(intent('KeyZ'), true);
    assert.equal(intent('KeyS'), false);
    assert.equal(intent('ArrowDown'), true);
    for (const option of ['repeat','isComposing','altKey','ctrlKey','metaKey']) {
      assert.equal(intent('KeyZ', {[option]:true}), false);
    }
    setBinding('back','Digit2');
    assert.equal(intent('Digit2', {key:'2'}), false);
    for (const k of ['Escape','Tab','Enter','Space','KeyE']) assert.equal(intent(k), false);
  } finally {resetBindings();}
});

test('offer shared cover only once confirmed for this student and this panel', () => {
  const game = {role:'student', phase:'round', round:2, openLids:[1],
    get hunter() {assert.fail('enemy reads');}, get heard(){assert.fail('private hints');}};
  const hint = more => repairExitText('en', 2, 1, {game:{...more}});
  assert.equal(repairExitText('en', 2, 1, {game}), 'Step away · lid stays open');
  for (const params of [{role:'monitor'}, {phase:'final'}, {round:1}, {openLids:[2]}, {openLids:undefined}]) {
    assert.equal(hint({role:'student', phase:'round', round:2, openLids:[1], ...params}), 'Step away');
  }
  assert.equal(repairExitText('ru', null, 1), 'Отойти');
  assert.equal(repairExitText('ru', 2, 1, {game}), 'Отойти · крышка останется открытой');
});

test('two-contact feedback uses finite, click-free, unamplified local samples', () => {
  for (const rate of [8000, 44100, 48000]) {
    const lid = panelContactPCM('lid', rate);
    const press = panelContactPCM('switch', rate);
    assert(lid.length > press.length * 3);
    for (const pcm of [lid, press]) {
      assert(pcm.length < .4 * rate && pcm.some(n => Math.abs(n) > .15));
      assert(pcm.every(n => Number.isFinite(n) && Math.abs(n) < .94));
      assert(Math.abs(pcm[0]) === 0 && Math.abs(pcm.at(-1)) === 0);
    }
  }
});

test('latch has two short contacts, bounded headroom and no session noise', () => {
  for (const rate of [8000, 44100, 48000, 96000]) {
    for (const [kind, seconds, cap, strike] of [['lid', .39, .70, .103], ['switch', .095, .56, .016]]) {
      const pcm = panelContactPCM(kind, rate);
      assert.equal(pcm.length, Math.ceil(rate * seconds));
      assert.deepEqual(pcm, panelContactPCM(kind, rate));
      assert(pcm.every(v => Math.abs(v) <= cap + 1e-6));
      for (const at of [0, strike]) {
        const hit = pcm.subarray(Math.floor(rate * at), Math.floor(rate * (at + .008)));
        assert(hit.some(v => Math.abs(v) > .08));
      }
    }
  }
});
