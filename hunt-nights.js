// Five nights of the solo Hunt. The first is the round everybody knows; each
// next one asks for more and gives the Monitor sharper ears and a quicker walk.
// His running speed never changes, so an escape that worked keeps working.
// `grid` shifts the search for wall places: every night hangs its panels elsewhere.
export const huntNights = Object.freeze([
  {grid: [0, 0], panels: 3, seconds: 180, pace: 1, reaction: .5, searchTime: 6},
  {grid: [2, 0], panels: 3, seconds: 165, pace: 1.12, reaction: .45, searchTime: 7},
  {grid: [1, 1], panels: 4, seconds: 200, pace: 1.12, reaction: .45, searchTime: 8},
  {grid: [1, 2], panels: 4, seconds: 185, pace: 1.24, reaction: .4, searchTime: 9},
  {grid: [2, 2], panels: 5, seconds: 220, pace: 1.32, reaction: .35, searchTime: 10},
].map(Object.freeze));

const ranks = Object.freeze([
  {ru: 'Новенький', en: 'New kid'},
  {ru: 'Остался после уроков', en: 'After-hours student'},
  {ru: 'Староста', en: 'Class captain'},
  {ru: 'Знает все коридоры', en: 'Knows every corridor'},
  {ru: 'Ночной сторож', en: 'Night guard'},
  {ru: 'Легенда НИШ', en: 'NIS legend'},
]);

export const huntRank = (survived, language = 'ru') => ranks[Math.min(ranks.length - 1, survived)][language === 'en' ? 'en' : 'ru'];

const key = 'nis-hunt-nights-v1';
const whole = (value, max) => Number.isInteger(value) && value >= 0 && value <= max ? value : 0;

// Kept in this browser only: nothing is sent anywhere.
export function createHuntRecords(storage = () => globalThis.localStorage) {
  function read() {
    let saved;
    try { saved = JSON.parse(storage()?.getItem(key) ?? 'null'); } catch {}
    const best = huntNights.map(({seconds}, i) => whole(saved?.best?.[i], seconds));
    return {survived: whole(saved?.survived, huntNights.length), wins: whole(saved?.wins, 1e6), best};
  }
  let record = read();
  return {
    get survived() { return record.survived; },
    get wins() { return record.wins; },
    // The night to play now: the first one not survived, then the last again.
    get night() { return Math.min(record.survived, huntNights.length - 1); },
    best: night => record.best[night] || null,
    finish(night, result, elapsed) {
      record = read(); // Another tab may have played meanwhile.
      const previous = record.best[night] || null, before = record.survived;
      if (result !== 'survived' || !huntNights[night]) return {previous, best: previous, record: false, promoted: false};
      const time = Math.min(huntNights[night].seconds, Math.max(1, Math.round(elapsed)));
      const faster = !previous || time < previous;
      if (faster) record.best[night] = time;
      record.wins++;
      record.survived = Math.max(record.survived, night + 1);
      try { storage()?.setItem(key, JSON.stringify(record)); } catch {}
      return {previous, best: record.best[night], record: faster, promoted: record.survived > before};
    },
  };
}
