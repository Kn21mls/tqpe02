// Opt-in Operators shot list. It only reads the authority's recorded evidence;
// a pose, an elapsed timer or a client-supplied label never awards a take.
const base = Object.freeze({stunt:1, comedy:2, creature:3});
const maxGap = 260;

function framed(event, frames) {
  // For an emote or a landing require the same performer before AND after
  // the action. A quick pan over someone, a lost sender, or a last-frame
  // button press isn't a sustained shot. The subject passed the optical
  // cone, range and line-of-sight test at each of these samples.
  if (event.kind === 'creature') return event.held >= 500 && !!event.witness;
  let start, end, airborne = false;
  for (const frame of frames) {
    if (frame.at < event.at - 850) continue;
    if (frame.at > event.at + 850) break;
    const actor = frame.actors.find(([id]) => id === event.actor);
    if (!actor || (end !== undefined && frame.at - end > maxGap)) {
      start = end = undefined;
      airborne = false;
      if (!actor) continue;
    }
    start ??= frame.at;
    end = frame.at;
    if (frame.at < event.at && actor[2] && actor[2][0] > event.floor + .1) airborne = true;
    if (end - start >= 500 && start < event.at && end >= event.at + 180 &&
        (event.kind !== 'stunt' || airborne)) return true;
  }
  return false;
}

const identity = e => e.kind === 'creature' ? e.kind : e.kind + ':' + e.actor;
export function createShotLedger(seed, team) {
  const featured = seed % 2 ? 'stunt' : 'comedy';
  const types = new Set(), artists = new Set(), seen = new Set();
  const target = {kind:'simulatedViews', amount:100 * (team.length + 2)};
  let score = 0;
  function scoreTake(events, frames, owner) {
    let points = 0;
    for (const event of events) {
      const key = identity(event);
      event.points = 0;
      event.original = false;
      if (!Object.hasOwn(base,event.kind)) event.reason = 'ambient';
      else if (!framed(event, frames)) event.reason = 'short';
      else if (seen.has(key)) event.reason = 'repeat';
      else {
        const first = !types.has(event.kind);
        event.points = base[event.kind];
        if (first && types.size) { event.variety = true; event.points++; }
        if (first && event.kind === featured) { event.featured = true; event.points++; }
        if (artists.size && !artists.has(owner)) { event.relay = true; event.points++; }
        event.original = true;
        points += event.points;
        seen.add(key);
        types.add(event.kind);
        artists.add(owner);
      }
    }
    score += points;
    return points;
  }
  return {
    target, scoreTake,
    snapshot: () => ({v:1, featured, kinds:[...types], required:2, views:score * 100}),
    met: () => types.size >= 2 && score * 100 >= target.amount,
  };
}

// Summary never sends positions, player IDs or replay poses. Keep the full
// explanation in the requested clip rather than duplicating it at 20 Hz.
export function takeNotes(events) {
  const points = new Map();
  const reasons = new Set();
  for (const e of events) {
    if (e.points) points.set(e.kind, (points.get(e.kind) ?? 0) + e.points);
    else if (e.reason) reasons.add(e.reason);
  }
  return {points:[...points], reasons:[...reasons]};
}
