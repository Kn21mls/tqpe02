// Small native-control panel in the existing lobby HUD. The client never
// decides a winner and only sees the private view projected by the server.
const words = {
  ru: {
    title: 'Камень, ножницы, бумага', player: 'Соперник', invite: 'Пригласить',
    incoming: 'Приглашает:', outgoing: 'Ждём ответа:', accept: 'Принять',
    decline: 'Отклонить', cancel: 'Отменить', choose: 'Сделай выбор:',
    locked: 'Выбор принят. Ждём соперника.', rock: 'Камень', paper: 'Бумага',
    scissors: 'Ножницы', win: 'Победа', lose: 'Поражение', tie: 'Ничья', versus: 'против',
    unavailable: 'Нужен второй игрок',
  },
  en: {
    title: 'Rock, paper, scissors', player: 'Opponent', invite: 'Invite',
    incoming: 'Invitation from:', outgoing: 'Waiting for:', accept: 'Accept',
    decline: 'Decline', cancel: 'Cancel', choose: 'Make your choice:',
    locked: 'Choice locked. Waiting for your opponent.', rock: 'Rock', paper: 'Paper',
    scissors: 'Scissors', win: 'Win', lose: 'Loss', tie: 'Draw', versus: 'versus',
    unavailable: 'A second player is needed',
  }
};
const isChoice = value => ['rock', 'paper', 'scissors'].includes(value);

export function createRpsHud(parent, send) {
  const box = document.createElement('details');
  box.id = 'rps-hud';
  box.hidden = true;
  const title = document.createElement('summary');
  const area = document.createElement('div');
  box.append(title, area);
  // Leave native button/summary/select activation intact, but don't let a
  // focused HUD control's Space/arrows trigger the game's global bindings.
  box.addEventListener('keydown', event => {
    if (event.key !== 'Escape' && event.target.closest('summary, button, select')) event.stopPropagation();
  });
  parent.append(box);
  let signature, seen;
  const button = (label, action) => {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'ghost';
    node.textContent = label;
    node.addEventListener('click', action);
    return node;
  };
  const status = text => {
    const node = document.createElement('p');
    node.setAttribute('role', 'status');
    node.textContent = text;
    return node;
  };

  return {
    update({snapshot, self, language, active}) {
      const game = snapshot?.game;
      if (!active || game?.phase !== 'wait' || !game.rpsAvailable) {
        box.hidden = true;
        box.open = false;
        area.replaceChildren();
        signature = seen = undefined;
        return;
      }
      const copy = words[language] ?? words.ru;
      const duel = game.rps;
      const peers = snapshot.players.filter(player => player.id !== self && player.pose);
      // Only include rendered state. The opponent's lock flag doesn't
      // change the available controls or their text.
      const visibleDuel = duel && [duel.id, duel.stage, duel.opponent, duel.incoming,
        duel.locked, duel.result, duel.selfChoice, duel.opponentChoice];
      const next = JSON.stringify([language, game.round, visibleDuel, peers.map(({id, name}) => [id, name])]);
      box.hidden = false;
      if (next === signature) return;
      signature = next;
      const focused = area.contains(parent.ownerDocument.activeElement);
      const mountedSelect = area.querySelector('select')?.value;
      area.replaceChildren();
      title.textContent = copy.title;
      if (duel && duel.id !== seen && duel.incoming) box.open = true;
      seen = duel?.id;
      const name = peers.find(peer => peer.id === duel?.opponent)?.name || copy.player;
      const command = (action, data = {}) => send(action, {round: game.round,
        ...(duel ? {match: duel.id} : {}), ...data});
      if (!duel) {
        if (!peers.length) {
          area.append(status(copy.unavailable));
          if (focused) title.focus();
          return;
        }
        const select = document.createElement('select');
        select.setAttribute('aria-label', copy.player);
        for (const peer of peers) {
          const option = document.createElement('option');
          option.value = peer.id;
          option.textContent = peer.name || copy.player;
          select.append(option);
        }
        if (peers.some(peer => peer.id === mountedSelect)) select.value = mountedSelect;
        area.append(select, button(copy.invite, () => command('invite', {target: select.value})));
      } else if (duel.stage === 'invite') {
        area.append(status((duel.incoming ? copy.incoming : copy.outgoing) + ' ' + name));
        if (duel.incoming) {
          area.append(button(copy.accept, () => command('accept')), button(copy.decline, () => command('decline')));
        } else area.append(button(copy.cancel, () => command('cancel')));
      } else if (duel.stage === 'choose') {
        area.append(status(duel.locked ? copy.locked : copy.choose));
        if (!duel.locked) for (const choice of ['rock', 'paper', 'scissors']) {
          area.append(button(copy[choice], () => command('pick', {choice})));
        }
      } else if (duel.stage === 'result' && ['win', 'lose', 'tie'].includes(duel.result)
          && isChoice(duel.selfChoice) && isChoice(duel.opponentChoice)) {
        area.append(status(copy[duel.result] + ': ' + copy[duel.selfChoice]
          + ' ' + copy.versus + ' ' + copy[duel.opponentChoice]));
      }
      if (focused) (area.querySelector('select, button') ?? title).focus();
    }
  };
}
