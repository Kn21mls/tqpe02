import {validBinPrecisionDistance} from './bin-precision.js';
import {tennisVolleyGoal} from './tennis-volley.js';

// This ledger is strictly local/device-only. Never trust it for a room or remote profile.
const prefix = 'nis-local-earned-v1:';
const xpPerRank = 30;
const finiteCount = value => Number.isInteger(value) && value > 0 && value <= 999;
const realTime = value => Number.isSafeInteger(value) && value > 0 && value <= 8.64e15;
export const planeAchievementMinMeters = 1;
const binTiers = Object.freeze([
  Object.freeze({event:'binPrecision2', id:'paper-precision-2m', metres:2, xp:10,
    ru:'Точный бросок с двух метров', en:'Two-metre paper toss'}),
  Object.freeze({event:'binPrecision25', id:'paper-precision-25dm', metres:2.5, xp:15,
    ru:'Точный бросок с двух с половиной метров', en:'Two-and-a-half-metre paper toss'}),
]);
export function nextBinPrecisionTarget(snapshot) {
  if (snapshot == null) return null;
  return binTiers.find(tier => !snapshot.achievements.some(award => award.id === tier.id))?.metres ?? null;
}
const catalogue = Object.freeze({
  plane: Object.freeze({id:'first-glide', xp:10, ru:'Первый полёт', en:'First glide',
    qualifies: distance => Number.isFinite(distance) && distance >= planeAchievementMinMeters && distance < 120}),
  basket: Object.freeze({id:'first-basket', xp:10, ru:'Первый бросок в кольцо', en:'First basket',
    qualifies: (score) => finiteCount(score)}),
  bottle: Object.freeze({id:'first-flip', xp:10, ru:'Первый переворот', en:'First bottle flip',
    qualifies: (score) => score?.outcome === 'landed' && finiteCount(score.streak)}),
  tennis: Object.freeze({id:'wall-rally', xp:15, ru:'Серия у стены', en:'Wall rally',
    qualifies: (score) => score?.phase === 'returned' && finiteCount(score.streak) && score.streak >= 2}),
  tennisVolley: Object.freeze({id:'clean-wall-rally', xp:15, ru:'Ловля с лёта', en:'Clean catches',
    qualifies: (score) => score?.phase === 'completed' && score.catches === tennisVolleyGoal}),
  ...Object.fromEntries(binTiers.map(({event,id,metres,xp,ru,en}) => [event,
    Object.freeze({id,xp,ru,en,qualifies: distance => validBinPrecisionDistance(distance) && distance >= metres})])),
  course: Object.freeze({id:'first-course', xp:15, ru:'Полоса пройдена', en:'First course finish',
    qualifies: (score) => score?.phase === 'finished' && score.total === 3 && score.next === 3 &&
      Number.isSafeInteger(score.elapsed) && score.elapsed >= 1 && score.elapsed <= 90_000}),
});

// Highest coverage first. A device title is derived, never an extra stored or synced field.
const titleRules = Object.freeze([
  Object.freeze({id:'free-play-allrounder', ru:'Универсал', en:'All-rounder',
    needs: Object.freeze(['first-glide','first-basket','first-flip','wall-rally','first-course'])}),
  Object.freeze({id:'paper-sharpshooter', ru:'Меткий бросок', en:'Paper sharpshooter',
    needs: Object.freeze([binTiers.at(-1).id])}),
  Object.freeze({id:'trick-shot', ru:'Мастер трюков', en:'Trick shot',
    needs: Object.freeze(['first-basket','first-flip'])}),
  Object.freeze({id:'route-runner', ru:'Бегун', en:'Route runner',
    needs: Object.freeze(['first-course'])}),
  Object.freeze({id:'paper-pilot', ru:'Пилот', en:'Paper pilot',
    needs: Object.freeze(['first-glide'])}),
]);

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
    const earned = new Set(achievements.map(record => record.id));
    const titles = Object.freeze(titleRules.flatMap(({id,ru,en,needs}) =>
      needs.every(key => earned.has(key)) ? [Object.freeze({id,ru,en})] : []));
    return Object.freeze({scope:'device', xp, level: 1 + Math.floor(xp / xpPerRank),
      achievements: Object.freeze(achievements), titles, featuredTitle: titles[0] ?? null});
  }
  function observe(event, evidence) {
    if (!Object.hasOwn(catalogue, event)) return null;
    const entry = catalogue[event];
    if (!entry.qualifies(evidence) || memory.has(entry.id) || saved(entry.id) != null) return null;
    const at = clock();
    if (!realTime(at)) return null;
    memory.set(entry.id, at);
    try { storage()?.setItem(prefix + entry.id, String(at)); } catch {}
    return Object.freeze({id:entry.id, event, xp:entry.xp, ru:entry.ru, en:entry.en, at});
  }
  return {
    snapshot,
    observe,
    // A qualifying far shot can reach both tiers together; the HUD highlights
    // the strongest newly earned result. Never derive XP from a saved PB.
    observeBinPrecision(distance) {
      let newest = null;
      for (const tier of binTiers) newest = observe(tier.event, distance) ?? newest;
      return newest;
    },
  };
}
