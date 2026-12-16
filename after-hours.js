// Local listening events. No positions from other clients and no simulation
// commands. A visual response is reserved for the unshared school.
const profiles = {
  free: {opening: 24, rest: 69, gain: 0.89, sounds: ['relay', 'drag', 'footfall', 'bell']},
  hunt: {opening: 16, rest: 38, gain: 0.63, sounds: ['relay', 'drag']},
  operators: {opening: 14, rest: 33, gain: 0.95, sounds: ['relay', 'bell', 'drag']},
  seek: {opening: 38, rest: 94, gain: 0.28, sounds: ['relay']},
};
export function eveningZone(point, floor, acoustics, sample, map) {
  if (floor === 'room_305_floor') return '305';
  if (sample.venue) return sample.venue;
  if (acoustics === 'stairs' || /^stair/.test(floor)) return 'stairs';
  if (acoustics === 'gym' || /спортивное|court_/.test(floor)) return 'gym';
  if (/hall_maple|зала|hall_fabric|кресел/.test(floor)) return 'hall';
  if (/canteen|dining|столовая/i.test(floor)) return 'canteen';
  if (/locker|раздевал/i.test(floor)) return 'locker';
  if (sample.room) {
    const bounds = map.operatorsReview?.bounds;
    if (
      bounds &&
      point.x >= bounds.min[0] &&
      point.y >= bounds.min[1] &&
      point.z >= bounds.min[2] &&
      point.x <= bounds.max[0] &&
      point.y <= bounds.max[1] &&
      point.z <= bounds.max[2]
    )
      return '305';
    return 'classroom';
  }
  const gallery = map.spawns.find((s) => s.id === 'glass-gallery')?.position;
  if (
    gallery &&
    Math.abs(point.y - gallery[1]) < 1.6 &&
    Math.abs(point.x - gallery[0]) < 2.35 &&
    point.z > gallery[2] - 1 &&
    point.z < gallery[2] + 23
  )
    return 'gallery';
  const entry = map.spawns.find((s) => s.id === 'ground-floor')?.position;
  if (entry && Math.abs(point.y - entry[1]) < 1.3 && Math.hypot(point.x - entry[0], point.z - entry[2]) < 9)
    return 'entry';
  const voidEdge = map.spawns.find((s) => s.id === 'atrium')?.position;
  if (acoustics === 'atrium' || (voidEdge && Math.hypot(point.x - voidEdge[0], point.z - voidEdge[2]) < 10))
    return 'atrium';
  return acoustics === 'room' ? 'classroom' : 'corridor';
}

export function createAfterHours(random = Math.random) {
  let event = null,
    elapsed = 0,
    quiet = 0,
    age = 0,
    previous,
    session,
    remaining = 0,
    tension = 0;
  let forced = null;
  const frame = {phase: 'idle', kind: null, strength: 0, loss: 0, source: null};
  function clear() {
    event = null;
    frame.phase = 'idle';
    frame.kind = null;
    frame.strength = frame.loss = 0;
    frame.source = null;
  }
  function reset() {
    clear();
    session = previous = forced = null;
    remaining = quiet = age = tension = 0;
  }
  function tick(dt, state, select) {
    const {mode, zone, players = 1, pool = 0, active, blocked, quietMode, shared, round = 0} = state;
    const profile = Object.hasOwn(profiles, mode) && profiles[mode],
      id = mode + '/' + round;
    if (session !== id) {
      reset();
      session = id;
      remaining = profile ? profile.opening * (0.85 + random() * 0.55) : Infinity;
    }
    if (!profile || !active || blocked) {
      if (event) remaining = Math.max(remaining, profile?.rest ?? 0);
      if (blocked) remaining = Math.max(remaining, 8);
      clear();
      forced = null;
      quiet = 0;
      return frame;
    }
    if (!(dt > 0 && dt <= 0.25)) return frame;
    age += dt;
    const stillness = zone === 'classroom' || zone === '305' || zone === 'gallery' || zone === 'stairs';
    const target = Math.min(
      1,
      (0.24 + 0.26 * (1 - pool) + 0.22 * Number(stillness) + 0.28 * Math.min(age / 110, 1)) /
        (1 + 0.16 * Math.min(4, players - 1))
    );
    tension += (target - tension) * dt * 0.18;
    if (!event) {
      quiet += dt;
      remaining -= dt * (0.74 + tension * 0.46);
      if (!forced && (quiet < 5 || remaining > 0)) return frame;
      const sounds = profile.sounds.filter((s) => s !== previous || profile.sounds.length === 1);
      const kind =
        forced ??
        (stillness && sounds.includes('drag') && random() < 0.42
          ? 'drag'
          : sounds[Math.floor(random() * sounds.length)]);
      forced = null;
      const source = select(kind, random);
      remaining = profile.rest * (0.85 + 0.65 * random()) * (quietMode ? 1.65 : 1);
      if (!source) return frame;
      previous = kind;
      quiet = elapsed = 0;
      event = {
        kind,
        source,
        hush: 1.35 + random() * 1.85,
        hold: kind === 'footfall' ? 2.4 : 1.4,
        strength: profile.gain * (0.64 + 0.36 * tension),
        visual: !shared && mode !== 'seek' && (kind === 'relay' || kind === 'footfall'),
      };
    }
    const {kind, source, hush, hold, strength, visual} = event;
    elapsed += dt;
    const t = elapsed - hush;
    if (t > hold + 4.35) {
      clear();
      tension *= 0.25;
      return frame;
    }
    frame.phase = t < 0 ? 'hush' : t < hold ? 'signal' : t < hold + 1.75 ? 'echo' : 'release';
    frame.kind = kind;
    frame.source = source;
    const rise = Math.min(1, elapsed / hush),
      fade = Math.max(0, 1 - Math.max(0, t - hold - 1.75) / 2.6);
    frame.strength = strength * rise * fade * (quietMode ? 0.42 : 1);
    const dim = Math.min(1, Math.max(0, (t + 0.35) / 0.74)) * fade;
    frame.loss = visual && !quietMode ? dim * dim * (3 - 2 * dim) * 0.85 : 0;
    return frame;
  }
  return {
    tick,
    reset,
    get busy() {
      return !!event;
    },
    review(kind) {
      if (event || !profiles.free.sounds.includes(kind)) return false;
      forced = kind;
      return true;
    },
  };
}

// Both cameras see the same row breathe out from the gallery towards the
// atrium. Derive this directly from the filming timestamp, including rejoin.
// No commands, scoring events, local timers or changes to the door protocol.
export function takeLight(state, round, lamps) {
  if (state?.phase !== 'filming' || !Number.isFinite(state.now) || !lamps.length) return null;
  const seconds = state.now / 1000;
  const t = seconds - (round % 2 ? 31 : 46);
  const beat = t > 60 ? t - 67 : t;
  if (beat < 0 || beat >= 10) return null;
  const index = Math.floor(beat / 5);
  const local = beat - index * 5;
  const f = Math.min(1, local / 1.35, (5 - local) / 2.35);
  return {point: lamps[index % lamps.length], loss: 0.86 * f * f * (3 - 2 * f)};
}
