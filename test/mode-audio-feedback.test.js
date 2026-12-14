import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createModeAudioFeedback} from '../mode-audio-feedback.js';

const self = 'me';
function send(tracker, mode, options) {
  const {tick, serverTime = tick * 100, ...game} = options;
  return tracker.update({
    mode, tick, serverTime, game: {
      round: 1, phase:'round', role:mode === 'chaos' ? 'student' : 'seeker',
      caught: [], ...(mode === 'chaos' ? {team:'blue', blue:0, red:0} : {hunter:self}),
      ...game,
    },
    get players() { throw new Error('mode cues must not inspect another player or their position'); },
  }, self);
}

test('Chaos emits only for its own accepted score, at most one per spaced update with no replay', () => {
  const audio = createModeAudioFeedback();
  assert.equal(send(audio, 'chaos', {tick:1, blue:2}), undefined);
  assert.equal(send(audio, 'chaos', {tick:2, blue:2, red:1}), undefined);
  assert.equal(send(audio, 'chaos', {tick:3, blue:3, red:1}), 'chaos-score');
  assert.equal(send(audio, 'chaos', {tick:3, blue:4}), undefined, 'duplicate tick');
  assert.equal(send(audio, 'chaos', {tick:2, blue:5}), undefined, 'older tick');
  assert.equal(send(audio, 'chaos', {tick:4, blue:9, serverTime:100}), undefined, 'regressed clock');
  assert.equal(send(audio, 'chaos', {tick:4, blue:4, red:3}), undefined, 'cooldown consumes without backlog');
  assert.equal(send(audio, 'chaos', {tick:9, blue:4, red:3}), undefined);
  assert.equal(send(audio, 'chaos', {tick:10, blue:2, red:3}), undefined, 'regressed score cannot reset high water mark');
  assert.equal(send(audio, 'chaos', {tick:11, blue:4, red:3}), undefined);
  assert.equal(send(audio, 'chaos', {tick:12, blue:5, red:3}), 'chaos-score');
  assert.equal(send(audio, 'chaos', {tick:13, blue:6, caught:[self]}), undefined);
  assert.equal(send(audio, 'chaos', {tick:14, blue:7, role:'spectator'}), undefined);
});

test('only actual Seek seeker hears the observed end of the head start', () => {
  const seeker = createModeAudioFeedback();
  assert.equal(send(seeker, 'seek', {tick:1, phase:'prep', seconds:2}), undefined);
  assert.equal(send(seeker, 'seek', {tick:2, phase:'prep', seconds:1}), undefined);
  assert.equal(send(seeker, 'seek', {tick:3, phase:'round', seconds:90}), 'seek-start');
  assert.equal(send(seeker, 'seek', {tick:4, phase:'round', seconds:90}), undefined);
  assert.equal(send(seeker, 'seek', {tick:5, phase:'prep', seconds:1}), undefined, 'phase cannot rewind');
  assert.equal(send(seeker, 'seek', {tick:6, phase:'round', seconds:89}), undefined);
  for (const [role, hunter, caught] of [
    ['hider','opponent',[]], ['seeker','opponent',[]], ['seeker',self,[self]], [undefined,self,[]],
  ]) {
    const quiet = createModeAudioFeedback();
    assert.equal(send(quiet, 'seek', {tick:1, phase:'prep', role, hunter, caught}), undefined);
    assert.equal(send(quiet, 'seek', {tick:2, phase:'round', role, hunter, caught}), undefined);
  }
});

test('normal result needs observed round start and published winner, even for a caught hider', () => {
  for (const [mode, winner, selfView] of [
    ['chaos','draw', {}],
    ['seek','monster', {role:'hider', hunter:'seeker'}],
  ]) {
    const audio = createModeAudioFeedback();
    assert.equal(send(audio, mode, {tick:1, phase:'prep', ...selfView}), undefined);
    assert.equal(send(audio, mode, {tick:2, phase:'round', ...selfView}), undefined);
    assert.equal(send(audio, mode, {tick:3, phase:'final', winner, caught:[self], ...selfView}), 'round-end');
    assert.equal(send(audio, mode, {tick:4, phase:'final', winner, ...selfView}), undefined);
  }
  for (const winner of ['abandoned', undefined, 'blue']) {
    const audio = createModeAudioFeedback();
    send(audio, 'seek', {tick:1, phase:'prep'});
    send(audio, 'seek', {tick:2});
    assert.equal(send(audio, 'seek', {tick:3, phase:'final', winner}), undefined);
  }
});

test('reconnect, long idle and newer round establish fresh monotone cursors without a catch-up sound', () => {
  const audio = createModeAudioFeedback();
  assert.equal(send(audio,'seek',{tick:1, phase:'final', winner:'students'}), undefined);
  assert.equal(send(audio,'seek',{tick:2, phase:'prep', round:2}), undefined);
  assert.equal(send(audio,'seek',{tick:22, phase:'round', round:2}), undefined, 'missed twenty packet-time steps');
  assert.equal(send(audio,'seek',{tick:23, phase:'final', winner:'students', round:2}), undefined);
  audio.clear();
  assert.equal(send(audio,'chaos',{tick:1, blue:10}), undefined, 'restored snapshot already contains the score');
  assert.equal(send(audio,'chaos',{tick:2, blue:10}), undefined);
  assert.equal(send(audio,'chaos',{tick:3, blue:11}), 'chaos-score');
  assert.equal(send(audio,'chaos',{tick:4, round:2, blue:0, phase:'prep'}), undefined);
  assert.equal(send(audio,'chaos',{tick:5, round:1, blue:99, phase:'round'}), undefined, 'older round ignored even with future tick');
  assert.equal(send(audio,'chaos',{tick:6, round:2, blue:0}), undefined);
  assert.equal(send(audio,'chaos',{tick:8, round:2, blue:1}), 'chaos-score');
});


test('Seek consumes no hidden or proximity data; public phase alone drives the cue', () => {
  const audio = createModeAudioFeedback();
  function view(phase, tick) {
    const game = {phase, round:1, role:'seeker', hunter:self, caught:[]};
    for (const field of ['nearby','items','myFall','busyCovers','coverMotions','seekDecoy','seekKnockSeconds','marked','heard']) {
      Object.defineProperty(game, field, {get() { throw new Error('unexpected private read: ' + field); }});
    }
    return {mode:'seek', tick, serverTime: tick * 100, game};
  }
  assert.equal(audio.update(view('prep', 1), self), undefined);
  assert.equal(audio.update(view('round', 2), self), 'seek-start');
});
