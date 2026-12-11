// One short, consented ally carry per participant. All positions are computed
// from authority-accepted movement, never from the command payload.
const offerLifetime = 5000;
const carryLifetime = 15000;
const offerCooldown = 2000;
const reach = 1.55;

export function createRoomCarry({available, actorEligible, targetEligible, visible, advance}) {
  const state = game => game.carry ??= {serial: 0, offers: new Map(), active: new Map()};
  const match = (record, id) => record.actor === id || record.target === id;
  const active = (game, id) => {
    const records = game.carry?.active;
    if (!records) return null;
    return records.get(id) ?? [...records.values()].find(row => row.target === id) ?? null;
  };
  const carrying = (game, id) => game.carry?.active.has(id) ?? false;
  const carriedBy = (game, id) => {
    const record = active(game, id);
    return record?.target === id ? record.actor : null;
  };
  const pending = (game, id, time) => [...(game.carry?.offers.values() ?? [])].some(row => row.until > time && match(row, id));

  function eligible(game, actor, target, near) {
    if (!available(game) || actor === target || !actorEligible(game, actor) || !targetEligible(game, target)) return false;
    if (game.roster.get(actor.id)?.team !== game.roster.get(target.id)?.team || !game.roster.get(actor.id)?.team) return false;
    if (!near) return true;
    const feet = game.fallen.get(target.id).feet;
    return Math.abs(actor.pose[1] - feet[1]) <= .45 &&
      Math.hypot(actor.pose[0] - feet[0], actor.pose[2] - feet[2]) <= reach;
  }

  function clearPlayer(game, id) {
    if (!game.carry) return false;
    const records = game.carry;
    let changed = false;
    for (const [key, row] of records.offers) {
      if (match(row, id)) { records.offers.delete(key); changed = true; }
    }
    for (const [key, row] of records.active) {
      if (match(row, id)) { records.active.delete(key); changed = true; }
    }
    return changed;
  }

  function maintain(room, time) {
    const {game, players} = room, records = game.carry;
    if (!records) return;
    for (const [key, row] of records.offers) {
      if (row.until <= time || !eligible(game, players.get(row.actor), players.get(row.target), true)) records.offers.delete(key);
    }
    for (const [key, row] of records.active) {
      if (row.until <= time || !eligible(game, players.get(row.actor), players.get(row.target), false)) records.active.delete(key);
    }
  }

  function command(room, peer, message, time) {
    const {game, players} = room;
    maintain(room, time);
    const action = message.action;
    if (action === 'cancel') return clearPlayer(game, peer.id);

    if (action === 'offer') {
      const target = typeof message.target === 'string' && players.get(message.target);
      if (!eligible(game, peer, target, true) || active(game, peer.id) || active(game, target.id) ||
          pending(game, peer.id, time) || pending(game, target.id, time) || time < (peer.nextCarryOfferAt ?? 0) ||
          !visible(game, peer.pose, game.fallen.get(target.id).feet)) return false;
      const records = state(game);
      const id = ++records.serial;
      records.offers.set(id, {id, actor: peer.id, target: target.id, until: time + offerLifetime});
      peer.nextCarryOfferAt = time + offerCooldown;
      return true;
    }
    if (!Number.isSafeInteger(message.offerId) || (action !== 'accept' && action !== 'decline')) return false;
    const records = game.carry;
    const offer = records?.offers.get(message.offerId);
    if (!offer || offer.target !== peer.id) return false;
    records.offers.delete(offer.id);
    if (action === 'decline') return true;

    const actor = players.get(offer.actor);
    if (!eligible(game, actor, peer, true) || active(game, actor.id) || active(game, peer.id) ||
        !visible(game, actor.pose, game.fallen.get(peer.id).feet)) return false;
    records.active.set(actor.id, {actor: actor.id, target: peer.id, until: time + carryLifetime});
    return true;
  }

  function follow(room, actor, pose, time) {
    const {game} = room;
    if (!carrying(game, actor.id)) return;
    maintain(room, time);
    const row = game.carry.active.get(actor.id);
    if (!row) return;
    const target = room.players.get(row.target);
    const fall = game.fallen.get(row.target);
    const point = advance(game, actor, pose, fall.feet);
    if (!point) { clearPlayer(game, actor.id); return; }
    fall.feet = point;
    target.pose = [...point, fall.yaw];
    target.poseAt = time;
  }

  function view(room, self, time) {
    const {game, players} = room;
    if (!available(game) || !self.bodyCarry) return {};
    const result = {}, row = active(game, self.id);
    if (row) {
      result.carryPartner = row.actor === self.id ? row.target : row.actor;
      if (row.target === self.id) result.carriedBy = row.actor;
    }
    const offers = [...(game.carry?.offers.values() ?? [])].filter(offer => offer.target === self.id && offer.until > time)
      .map(({id, actor, until}) => ({id, from: actor, until}));
    if (offers.length) result.carryOffers = offers;
    if (!row && actorEligible(game, self) && !pending(game, self.id, time) && time >= (self.nextCarryOfferAt ?? 0)) {
      const targets = [...players.values()].filter(peer => eligible(game, self, peer, true) &&
        !active(game, peer.id) && !pending(game, peer.id, time)).map(peer => peer.id);
      if (targets.length) result.carryTargets = targets;
    }
    return result;
  }
  return {command, follow, clearPlayer, maintain, carrying, carriedBy, view};
}
