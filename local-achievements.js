// This ledger is strictly local/device-only. Never trust it for a room or remote profile.
const prefix = 'nis-local-earned-v1:';
const xpPerRank = 30;
const finiteCount = value => Number.isInteger(value) && value > 0 && value <= 999;
const realTime = value => Number.isSafeInteger(value) && value > 0 && value <= 8.64e15;
export const planeAchievementMinMeters = 1;
const catalogue = Object.freeze({
  plane: Object.freeze({id:'first-glide', xp:10, ru:'Первый полёт', en:'First glide',
    qualifies: distance => Number.isFinite(distance) && distance >= planeAchievementMinMeters && distance < 120}),
  basket: Object.freeze({id:'first-basket', xp:10, ru:'Первый бросок в кольцо', en:'First basket',
    qualifies: (score) => finiteCount(score)}),
  bottle: Object.freeze({id:'first-flip', xp:10, ru:'Первый переворот', en:'First bottle flip',
    qualifies: (score) => score?.outcome === 'landed' && finiteCount(score.streak)}),
  tennis: Object.freeze({id:'wall-rally', xp:15, ru:'Серия у стены', en:'Wall rally',
    qualifies: (score) => score?.phase === 'returned' && finiteCount(score.streak) && score.streak >= 2}),
  course: Object.freeze({id:'first-course', xp:15, ru:'Полоса пройдена', en:'First course finish',
    qualifies: (score) => score?.phase === 'finished' && score.total === 3 && score.next === 3 &&
      Number.isSafeInteger(score.elapsed) && score.elapsed >= 1 && score.elapsed <= 90_000}),
});

export function createLocalAchievements({storage = () => globalThis.localStorage, clock = Date.now} = {}) {
  const memory = new Map();
  function saved(id) {
    try {
      const raw = storage()?.getItem(prefix + id);
      if (typeof raw !== 'string' || !/^\d{1,16}$/.test(raw)) return null;
      const parsed = Number(raw);
      return realTime(parsed) ? parsed : null;
    } catch { return null; }
  }
  function snapshot() {
    const achievements = Object.entries(catalogue).flatMap(([event, {id,xp,ru,en}]) => {
      const at = saved(id) ?? memory.get(id);
      return at == null ? [] : [Object.freeze({id, event, xp, ru, en, at})];
    });
    const xp = achievements.reduce((sum, record) => sum + record.xp, 0);
    return Object.freeze({scope:'device', xp, level: 1 + Math.floor(xp / xpPerRank), achievements: Object.freeze(achievements)});
  }
  return {
    snapshot,
    observe(event, evidence) {
      if (!Object.hasOwn(catalogue, event)) return null;
      const entry = catalogue[event];
      if (!entry.qualifies(evidence) || memory.has(entry.id) || saved(entry.id) != null) return null;
      const at = clock();
      if (!realTime(at)) return null;
      memory.set(entry.id, at);
      try { storage()?.setItem(prefix + entry.id, String(at)); } catch {}
      return Object.freeze({id:entry.id, event, xp:entry.xp, ru:entry.ru, en:entry.en, at});
    },
  };
}
