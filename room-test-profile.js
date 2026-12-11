import {applyPrivateRoomSettlement} from './room-private-progress.js';

// Test-only server capability; do not bind to any HTTP/WS route or live service.
export const profileCatalogVersion = 1;
export const profileAchievementCatalog = Object.freeze(
  [
    {id:'free-first-activity', mode:'free', status:'pending-authority'},
    {id:'hunt-team-repair', mode:'hunt', status:'pending-authority'},
    {id:'chaos-panelist', mode:'chaos', status:'test-active'},
    {id:'chaos-round-winner', mode:'chaos', status:'test-active'},
    {id:'chaos-relay-anchor', mode:'chaos', status:'test-active'},
    {id:'seek-completed-round', mode:'seek', status:'pending-authority'},
    {id:'operators-accepted-clip', mode:'operators', status:'pending-authority'},
  ].map(Object.freeze),
);

const isRoom = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
const isSlot = value => typeof value === 'string' && /^[0-9a-f]{10}$/.test(value);
const validWins = new Set(['blue','red','draw']);
const cap = n => Math.min(1_000_000,n);
const initialAccount = () => ({xp:0, eligibleRounds:0, wins:0, relayRounds:0, relayClears:0, bestRelayClears:0});
const title = score => score.relayRounds >= 2 && score.relayClears >= 3;

function readView(score) {
  const achievements = [
    ...(score.eligibleRounds ? ['chaos-panelist'] : []),
    ...(score.wins ? ['chaos-round-winner'] : []),
    ...(title(score) ? ['chaos-relay-anchor'] : []),
  ];
  const unlockedTitles = [
    ...(score.eligibleRounds ? ['chaos-panelist'] : []),
    ...(score.wins ? ['chaos-winner'] : []),
    ...(score.wins >= 3 ? ['chaos-veteran'] : []),
    ...(title(score) ? ['chaos-relay-anchor'] : []),
  ];
  return {
    version:1, catalogVersion:profileCatalogVersion, scope:'test-account',
    xp:score.xp, level:Math.min(10,1+Math.floor(score.xp/30)),
    achievements, unlockedTitles, stats:{chaos:{
      eligibleRounds:score.eligibleRounds, wins:score.wins,
      relayRounds:score.relayRounds, relayClears:score.relayClears,
    }}, records:{chaos:{bestRelayClears:score.bestRelayClears}},
  };
}

// db.read() supplies a private snapshot; transaction(updater) publishes a
// detached draft atomically only on return. A real adapter would require CAS
// across writers. verifySession is an out-of-band dev identity authority.
export function createTestAccountProgress({db, verifySession}) {
  function account(session) {
    const subject = verifySession(session);
    return typeof subject === 'string' && /^test:[a-z0-9_-]{1,48}$/.test(subject) ? subject : null;
  }
  return {
    bindTestSlot(incarnation, slot, session) {
      const subject = account(session);
      if (!subject || !isRoom(incarnation) || !isSlot(slot)) return false;
      return db.transaction(data => {
        if (data.rooms.has(incarnation)) return false; // never bind after any sealed outcome
        const room = data.bindings.get(incarnation) ?? new Map();
        if (room.has(slot)) return room.get(slot) === subject;
        // One seat per account in an incarnation; a room owner cannot transfer credit.
        if ([...room.values()].includes(subject)) return false;
        room.set(slot,subject);
        data.bindings.set(incarnation,room);
        return true;
      });
    },

    readTestProfile(session) {
      const subject = account(session);
      if (!subject) return;
      return readView(db.read().accounts.get(subject) ?? initialAccount());
    },

    read(incarnation) {
      return db.read().rooms.get(incarnation);
    },

    // Invoked only by the existing private arena finalization, never by a peer.
    // Whole sealed result, facts and profile increments are one write.
    sealRound(next) {
      if (!isRoom(next?.incarnation) || !Number.isSafeInteger(next.round) || next.round < 1 ||
          !validWins.has(next.winner) || !Array.isArray(next.facts) || next.facts.length > 12) return false;
      const slots = new Set();
      for (const fact of next.facts) {
        if (!Array.isArray(fact?.key) || fact.key.length !== 5 || fact.key[0] !== next.incarnation ||
            fact.key[1] !== next.round || !isSlot(fact.key[2]) || slots.has(fact.key[2]) ||
            fact.key[3] !== 'chaos-panel-finish' || fact.key[4] !== 1 || !isRoom(fact.id) ||
            typeof fact.won !== 'boolean' || (fact.won && next.winner === 'draw') ||
            (fact.relayClears !== undefined && (!Number.isSafeInteger(fact.relayClears) ||
              fact.relayClears < 1 || fact.relayClears > 256))) return false;
        slots.add(fact.key[2]);
      }
      return db.transaction(data => {
        const prior = data.rooms.get(next.incarnation);
        const sealed = applyPrivateRoomSettlement(prior,next);
        if (prior === sealed) return false;
        data.rooms.set(next.incarnation,sealed);
        const binding = data.bindings.get(next.incarnation);
        for (const {key,won,relayClears} of next.facts) {
          const subject = binding?.get(key[2]);
          if (!subject) continue;
          const score = data.accounts.get(subject) ?? initialAccount();
          score.xp = cap(score.xp + (won ? 10 : 5));
          score.eligibleRounds = cap(score.eligibleRounds + 1);
          if (won) score.wins = cap(score.wins + 1);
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
