// Local audio labels for public round changes. No player poses, names, hidden
// targets, decoys or events are processed. A cue mirrors an existing HUD fact.
const stages = {wait: 0, loading: 1, prep: 2, round: 3, final: 4};
const teams = new Set(['blue', 'red']);
const results = {
  chaos: new Set(['blue', 'red', 'draw']),
  seek: new Set(['students', 'monster']),
};
const maxSnapshotGap = 1500;
const scoreSpacing = 480;

export function createModeAudioFeedback() {
  let previous, highScore, sawStart = false, lastScoreAt = -Infinity;

  function clear() {
    previous = undefined;
    highScore = undefined;
    sawStart = false;
    lastScoreAt = -Infinity;
  }

  function update(snapshot, self) {
    const mode = snapshot?.mode;
    if (mode !== 'chaos' && mode !== 'seek') { clear(); return; }
    const {game, tick, serverTime: time} = snapshot;
    if (typeof self !== 'string' || !self || !game ||
        !Number.isSafeInteger(tick) || tick < 0 || !Number.isFinite(time) ||
        !Number.isSafeInteger(game.round) || game.round < 0 ||
        !Object.hasOwn(stages, game.phase)) return;
    const {phase, round, role, team} = game;
    const prev = previous?.mode === mode && previous.self === self ? previous : undefined;
    if (prev && (tick <= prev.tick || time < prev.time || round < prev.round ||
        (round === prev.round && stages[phase] < stages[prev.phase]))) return;

    const participant = mode === 'chaos' ? role === 'student' && teams.has(team)
      : typeof game.hunter === 'string' && !!game.hunter &&
        ((role === 'seeker' && game.hunter === self) || (role === 'hider' && game.hunter !== self));
    const eligible = participant && Array.isArray(game.caught) && !game.caught.includes(self);
    const score = mode === 'chaos' && participant && Number.isSafeInteger(game[team]) && game[team] >= 0
      ? game[team] : undefined;
    previous = {mode, self, round, phase, role, team, tick, time, eligible, participant};
    const continuous = prev && round === prev.round && role === prev.role && team === prev.team &&
      time - prev.time <= maxSnapshotGap && prev.participant === participant;
    if (!continuous) {
      // Initial snapshots and reconnect restores establish data, not sounds.
      highScore = score;
      sawStart = false;
      lastScoreAt = -Infinity;
      return;
    }
    const started = prev.phase === 'prep' && phase === 'round' && prev.eligible && eligible;
    if (started) sawStart = true;
    if (mode === 'seek' && role === 'seeker' && started) return 'seek-start';

    if (phase === 'final') {
      if (sawStart && prev.phase === 'round' && participant && results[mode].has(game.winner)) {
        sawStart = false;
        return 'round-end';
      }
      return;
    }
    if (mode !== 'chaos' || score === undefined) return;
    const increased = highScore !== undefined && score > highScore;
    highScore = Math.max(highScore ?? score, score);
    if (phase !== 'round' || prev.phase !== 'round' || !eligible || !increased ||
        time - lastScoreAt < scoreSpacing) return;
    lastScoreAt = time;
    return 'chaos-score';
  }

  return {update, clear};
}
