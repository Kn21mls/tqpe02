// Lobby-only RPS. Choices live in server memory, never in room checkpoints or
// broadcasts. The snapshot projection deliberately exposes no choice until both lock.
const choices = ['rock', 'paper', 'scissors'];
const beats = {rock: 'scissors', paper: 'rock', scissors: 'paper'};
const inviteTtl = 20_000, playTtl = 20_000, resultTtl = 8_000, inviteCooldown = 4_000;

export function createRoomRps(canPlay) {
  const byGame = new WeakMap();
  const find = game => byGame.get(game);
  const stateOf = game => {
    if (!find(game)) byGame.set(game, {matches: new Map(), nextInvite: new Map()});
    return find(game);
  };

  function release(game, id) {
    const state = find(game), match = state?.matches.get(id);
    if (!match) return;
    for (const member of [match.from, match.to]) state.matches.delete(member);
  }

  function tick(room, time) {
    const state = find(room.game);
    if (!state) return;
    if (room.game.phase !== 'wait') { byGame.delete(room.game); return; }
    for (const [id, match] of state.matches) {
      if (match.until <= time || !canPlay(room, room.players.get(match.from))
          || !canPlay(room, room.players.get(match.to))) release(room.game, id);
    }
    for (const [id, until] of state.nextInvite) {
      if (until <= time || !room.players.has(id)) state.nextInvite.delete(id);
    }
  }

  return {
    tick,
    release,
    command(room, player, message, time) {
      if (room.game.phase !== 'wait' || !canPlay(room, player)) return false;
      tick(room, time);
      const {matches, nextInvite} = stateOf(room.game);
      const action = message.action;
      if (action === 'invite') {
        const target = typeof message.target === 'string' && room.players.get(message.target);
        if (!target || target.id === player.id || !canPlay(room, target) || matches.has(player.id)
            || matches.has(target.id) || nextInvite.has(player.id)) return false;
        const match = {id: crypto.randomUUID(), from: player.id, to: target.id,
          stage: 'invite', until: time + inviteTtl, picks: new Map()};
        matches.set(player.id, match);
        matches.set(target.id, match);
        nextInvite.set(player.id, time + inviteCooldown);
        return true;
      }
      const match = matches.get(player.id);
      if (!match || message.match !== match.id) return false;
      if (match.stage === 'invite') {
        if ((action === 'decline' && player.id === match.to)
            || (action === 'cancel' && player.id === match.from)) {
          release(room.game, player.id);
          return true;
        }
        if (action !== 'accept' || player.id !== match.to) return false;
        match.stage = 'choose';
        match.until = time + playTtl;
        return true;
      }
      if (match.stage !== 'choose' || action !== 'pick' || !choices.includes(message.choice)
          || match.picks.has(player.id)) return false;
      match.picks.set(player.id, message.choice);
      if (match.picks.size === 2) {
        const a = match.picks.get(match.from), b = match.picks.get(match.to);
        match.winner = a === b ? null : beats[a] === b ? match.from : match.to;
        match.stage = 'result';
        match.until = time + resultTtl;
      }
      return true;
    },
    view(room, player, time) {
      const match = find(room.game)?.matches.get(player.id);
      if (room.game.phase !== 'wait' || !canPlay(room, player) || !match || time >= match.until) return null;
      const opponent = player.id === match.from ? match.to : match.from;
      const common = {id: match.id, stage: match.stage, opponent, incoming: player.id === match.to};
      if (match.stage === 'invite') return common;
      if (match.stage === 'choose') return {...common, locked: match.picks.has(player.id),
        opponentLocked: match.picks.has(opponent)};
      return {...common, selfChoice: match.picks.get(player.id), opponentChoice: match.picks.get(opponent),
        result: match.winner === null ? 'tie' : match.winner === player.id ? 'win' : 'lose'};
    }
  };
}
