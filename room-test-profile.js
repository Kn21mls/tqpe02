import {applyPrivateRoomSettlement} from './room-private-progress.js';

// Test-only server capability; do not bind to any HTTP/WS route or live service.
export const profileCatalogVersion = 1;
export const profileAchievementCatalog = Object.freeze(
  [
    {id:'free-first-activity', mode:'free', status:'pending-authority'},
    {id:'hunt-team-repair', mode:'hunt', status:'test-active'},
    {id:'chaos-panelist', mode:'chaos', status:'test-active'},
    {id:'chaos-round-winner', mode:'chaos', status:'test-active'},
    {id:'chaos-relay-anchor', mode:'chaos', status:'test-active'},
    {id:'seek-completed-round', mode:'seek', status:'pending-authority'},
    {id:'operators-accepted-clip', mode:'operators', status:'pending-authority'},
  ].map(Object.freeze),
);

export const profileEntitlementCatalog = Object.freeze([
  Object.freeze({id:'cosmetic.hunt-technician', kind:'cosmetic', achievement:'hunt-team-repair'}),
  Object.freeze({id:'emote.chaos-signal', kind:'emote', achievement:'chaos-round-winner'}),
  Object.freeze({id:'cosmetic.chaos-relay-mark', kind:'cosmetic', achievement:'chaos-relay-anchor'}),
]);

const maxCounter = 1_000_000;
const outcomeKeys = ['wins','losses','draws'];
const counter = n => Number.isSafeInteger(n) && n >= 0 && n <= maxCounter;
const emptyOutcomes = () => ({wins:0,losses:0,draws:0});

const isRoom = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
const isSlot = value => typeof value === 'string' && /^[0-9a-f]{10}$/.test(value);
const validWins = new Set(['blue','red','draw']);
const cap = n => Math.min(maxCounter,n);
const initialAccount = () => ({xp:0, eligibleRounds:0, wins:0, relayRounds:0, relayClears:0, bestRelayClears:0});
const title = score => score.relayRounds >= 2 && score.relayClears >= 3;

function readView(score) {
  const achievements = [
    ...(score.eligibleRounds ? ['chaos-panelist'] : []),
    ...(score.wins ? ['chaos-round-winner'] : []),
    ...(title(score) ? ['chaos-relay-anchor'] : []),
    ...(score.hunt?.wins ? ['hunt-team-repair'] : []),
  ];
  const unlockedTitles = [
    ...(score.eligibleRounds ? ['chaos-panelist'] : []),
    ...(score.wins ? ['chaos-winner'] : []),
    ...(score.wins >= 3 ? ['chaos-veteran'] : []),
    ...(title(score) ? ['chaos-relay-anchor'] : []),
    ...(score.hunt?.wins ? ['hunt-technician'] : []),
  ];
  return {
    version:1, catalogVersion:profileCatalogVersion, scope:'test-account',
    xp:score.xp, level:Math.min(10,1+Math.floor(score.xp/30)),
    achievements, unlockedTitles,
    entitlementIds:profileEntitlementCatalog.filter(item => achievements.includes(item.achievement)).map(item => item.id),
    stats:{chaos:{
      eligibleRounds:score.eligibleRounds, wins:score.wins,
      relayRounds:score.relayRounds, relayClears:score.relayClears,
      // Historical records predate outcome categories. Never assign those losses/draws from a revision guess.
      recordedOutcomes:{
        wins:score.outcomes?.wins ?? 0, losses:score.outcomes?.losses ?? 0, draws:score.outcomes?.draws ?? 0,
      },
    }, ...(score.hunt ? {hunt:{repairWins:score.hunt.wins,verifiedRepairsInWins:score.hunt.repairs}} : {})},
    records:{chaos:{bestRelayClears:score.bestRelayClears},
      ...(score.hunt ? {hunt:{bestRepairsInWin:score.hunt.best}} : {})},
  };
}

// db.read() supplies a private snapshot; transaction(updater) publishes a
// detached draft atomically only on return. A real adapter would require CAS
// across writers. verifySession is an out-of-band dev identity authority.
export function createTestAccountProgress({db, verifySession, now = Date.now}) {
  function validLease(lease,time) {
    return lease && isRoom(lease.id) && typeof lease.subject === 'string' &&
      /^test:[a-z0-9_-]{1,48}$/.test(lease.subject) &&
      Number.isSafeInteger(time) && time >= 0 && Number.isSafeInteger(lease.expiresAt) &&
      lease.expiresAt > time;
  }

  function activeLease(lease,data,time) {
    return validLease(lease,time) &&
      (data.revokedLeases === undefined || !data.revokedLeases.has(lease.id));
  }

  function verified(session) {
    // Never persist or return the handle, claims object, or verifier metadata.
    const lease = verifySession(session);
    return lease && {id:lease.id, subject:lease.subject, expiresAt:lease.expiresAt};
  }

  return {
    huntAwards:true,
    bindTestSlot(incarnation, slot, session) {
      if (!isRoom(incarnation) || !isSlot(slot)) return false;
      try {
        return db.transaction(data => {
          const lease = verified(session);
          if (!activeLease(lease,data,now()) || data.rooms.has(incarnation)) return false;
          const room = data.bindings.get(incarnation) ?? new Map();
          const subjectOf = entry => typeof entry === 'string' ? entry : entry?.subject;
          const assigned = room.get(slot);
          // Same-account refresh is allowed only on the first trusted lobby
          // path. Legacy subject-only bindings never imply an active lease.
          if (assigned && subjectOf(assigned) !== lease.subject) return false;
          if ([...room].some(([other,entry]) => other !== slot && subjectOf(entry) === lease.subject)) return false;
          room.set(slot,lease);
          data.bindings.set(incarnation,room);
          return true;
        }) === true;
      } catch {
        return false;
      }
    },

    revokeTestSession(session) {
      try {
        return db.transaction(data => {
          const lease = verified(session);
          if (!validLease(lease,now())) return false;
          (data.revokedLeases ??= new Set()).add(lease.id);
          return true;
        }) === true;
      } catch {
        return false;
      }
    },

    readTestProfile(session) {
      try {
        const lease = verified(session), time = now();
        if (!validLease(lease,time)) return;
        const data = db.read();
        if (!activeLease(lease,data,time)) return;
        const score = data.accounts.get(lease.subject);
        if (score === undefined) return readView(initialAccount());
        if (!score || !Object.keys(initialAccount()).every(key => counter(score[key])) ||
            (score.outcomes !== undefined && (!score.outcomes || !outcomeKeys.every(key => counter(score.outcomes[key])))) ||
            (score.hunt !== undefined && (!score.hunt || !['wins','repairs','best'].every(key => counter(score.hunt[key]))))) return;
        return readView(score);
      } catch {
        // Missing verifier/store, stale or malformed session and corrupt
        // account state must not produce a seemingly authorized zero profile.
        return undefined;
      }
    },

    read(incarnation) {
      return db.read().rooms.get(incarnation);
    },

    // Invoked only by the existing private arena finalization, never by a peer.
    // Whole sealed result, facts and profile increments are one write.
    sealRound(next) {
      if (!isRoom(next?.incarnation) || !Number.isSafeInteger(next.round) || next.round < 1 ||
          !Array.isArray(next.facts) || next.facts.length > 12) return false;
      const mode = next.mode ?? 'chaos';
      const huntWon = next.winner === 'students' && next.resultReason === 'quota';
      const huntNoAward = next.facts.length === 0 &&
        ((next.winner === 'monster' && ['time','all-caught'].includes(next.resultReason)) ||
        (next.winner === 'abandoned' && ['not-ready','not-enough-players'].includes(next.resultReason)));
      if (mode === 'hunt' ? !huntWon && !huntNoAward : mode !== 'chaos' || !validWins.has(next.winner)) return false;
      const slots = new Set();
      for (const fact of next.facts) {
        if (!Array.isArray(fact?.key) || fact.key.length !== 5 || fact.key[0] !== next.incarnation ||
            fact.key[1] !== next.round || !isSlot(fact.key[2]) || slots.has(fact.key[2]) ||
            fact.key[3] !== (mode === 'hunt' ? 'hunt-repair-quota' : 'chaos-panel-finish') ||
            fact.key[4] !== 1 || !isRoom(fact.id) ||
            typeof fact.won !== 'boolean' || (fact.won && next.winner === 'draw') ||
            (fact.relayClears !== undefined && (!Number.isSafeInteger(fact.relayClears) ||
              fact.relayClears < 1 || fact.relayClears > 256))) return false;
        if (mode === 'hunt' ? !fact.won || fact.relayClears !== undefined || !Number.isSafeInteger(fact.huntRepairs) ||
            fact.huntRepairs < 1 || fact.huntRepairs > 8 : fact.huntRepairs !== undefined) return false;
        slots.add(fact.key[2]);
      }
      return db.transaction(data => {
        const prior = data.rooms.get(next.incarnation);
        if (prior && ((prior.mode ?? 'chaos') !== mode || next.round <= prior.final.round)) return false;
        const sealed = mode === 'hunt'
          ? {mode, final:{round:next.round, winner:next.winner, reason:next.resultReason, facts:next.facts}}
          : applyPrivateRoomSettlement(prior,next);
        data.rooms.set(next.incarnation,sealed);
        const binding = data.bindings.get(next.incarnation);
        const settledAt = now();
        for (const {key,won,relayClears,huntRepairs} of next.facts) {
          const lease = binding?.get(key[2]);
          if (!activeLease(lease,data,settledAt)) continue;
          const {subject} = lease;
          const score = data.accounts.get(subject) ?? initialAccount();
          score.xp = cap(score.xp + (won ? 10 : 5));
          if (mode === 'hunt') {
            const hunt = score.hunt ??= {wins:0,repairs:0,best:0};
            hunt.wins = cap(hunt.wins + 1);
            hunt.repairs = cap(hunt.repairs + huntRepairs);
            hunt.best = Math.max(hunt.best,huntRepairs);
            data.accounts.set(subject,score);
            continue;
          }
          score.eligibleRounds = cap(score.eligibleRounds + 1);
          if (won) score.wins = cap(score.wins + 1);
          const outcome = won ? 'wins' : next.winner === 'draw' ? 'draws' : 'losses';
          const tracked = score.outcomes ??= emptyOutcomes();
          tracked[outcome] = cap(tracked[outcome] + 1);
          if (relayClears) {
            score.relayRounds = cap(score.relayRounds + 1);
            score.relayClears = cap(score.relayClears + relayClears);
            score.bestRelayClears = Math.max(score.bestRelayClears,relayClears);
          }
          data.accounts.set(subject,score);
        }
        return true;
      });
    },
  };
}
