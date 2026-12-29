import assert from 'node:assert/strict';
import test from 'node:test';
import {createHuntRecords, huntNights, huntRank} from '../hunt-nights.js';
import {huntEnding, nightBrief} from '../hunt-ending.js';
import {gameCopy} from '../game-copy.js';

function store() {
  const values = new Map();
  return {getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), values};
}

test('a survived night opens the next one, a lost night is played again', () => {
  const disk = store(), records = createHuntRecords(() => disk);
  assert.equal(records.night, 0);
  assert.equal(records.finish(0, 'caught', 40).promoted, false);
  assert.equal(records.night, 0);
  assert.deepEqual(records.finish(0, 'survived', 121.4), {previous: null, best: 121, record: true, promoted: true});
  assert.equal(records.night, 1);
  assert.deepEqual(records.finish(0, 'survived', 150), {previous: 121, best: 121, record: false, promoted: false});
  assert.equal(records.finish(0, 'survived', 90).best, 90);
  const later = createHuntRecords(() => disk);
  assert.equal(later.best(0), 90);
  assert.equal(later.wins, 3);
  for (let night = 1; night < huntNights.length; night++) later.finish(night, 'survived', 100);
  assert.equal(later.survived, huntNights.length);
  assert.equal(later.night, huntNights.length - 1, 'the last night stays open');
});

test('broken, foreign or missing storage starts from the first night', () => {
  for (const text of ['{', 'null', '[]', '{"survived":99,"best":["a",-3,1e9]}']) {
    const disk = store();
    disk.values.set('nis-hunt-nights-v1', text);
    const records = createHuntRecords(() => disk);
    assert.equal(records.night, 0, text);
    assert.equal(records.best(0), null);
  }
  const blocked = createHuntRecords(() => { throw Error('private window'); });
  assert.equal(blocked.finish(0, 'survived', 100).record, true);
  assert.equal(blocked.night, 1, 'the session itself still moves on');
});

test('each night asks for no less than the one before', () => {
  for (let i = 1; i < huntNights.length; i++) {
    const [before, now] = [huntNights[i - 1], huntNights[i]];
    assert.ok(now.panels >= before.panels && now.pace >= before.pace && now.reaction <= before.reaction && now.searchTime >= before.searchTime);
    assert.ok(now.seconds / now.panels < before.seconds / before.panels || now.panels > before.panels);
  }
  assert.equal(huntRank(0), 'Новенький');
  assert.equal(huntRank(5, 'en'), 'NIS legend');
});

test('the ending names the reason, the next step and the record in both languages', () => {
  const base = {done: 1, quota: 3, night: 0, survived: 0, outcome: {best: null, previous: null, record: false, promoted: false, time: 50}};
  for (const language of ['ru', 'en']) {
    const copy = gameCopy[language], notes = new Set();
    for (const cause of ['run', 'lid', 'spark', 'door', 'thing', 'cover', 'seen']) notes.add(huntEnding({...base, result: 'caught', cause}, copy, language).note);
    notes.add(huntEnding({...base, result: 'unfinished', cause: ''}, copy, language).note);
    assert.equal(notes.size, 8);
    assert.ok([...notes].every(note => note && /[а-я]/i.test(note) === (language === 'ru')));
    const won = huntEnding({...base, result: 'survived', done: 3, survived: 1,
      outcome: {best: 95, previous: 121, record: true, promoted: true, time: 95}}, copy, language);
    assert.equal(won.rows.length, 3);
    assert.equal(won.rows[1].score, '1:35');
    assert.ok(won.again && won.note.includes(nightBrief(1, language)));
    assert.equal(huntEnding({...base, night: 4, result: 'survived', survived: 5, outcome: {best: 95, record: false, time: 99}}, copy, language).again, '');
  }
});
