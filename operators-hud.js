// Neutral match-only controls. No start-screen or lobby markup is owned here.
import {sampleOperatorsClip} from './operators-round.js';

export function createOperatorsHud(parent, command, onFrame) {
  const root = document.createElement('details');
  root.id = 'operators-hud';
  root.hidden = true;
  root.open = true;
  const summary = document.createElement('summary');
  const actions = document.createElement('div');
  const clips = document.createElement('div');
  const playback = document.createElement('output');
  const target = document.createElement('p');
  target.id = 'operators-team-target';
  target.hidden = true;
  const result = document.createElement('p');
  result.id = 'operators-team-result';
  result.hidden = true;
  root.append(summary, target, actions, result, clips, playback);
  parent.append(root);
  let room, own, labels = 'ru', state, key, currentClip, request, animation, clock;
  const say = (ru, en) => labels === 'en' ? en : ru;
  const fire = (type, extra) => command(type, extra);
  const button = (area, id, text, handle) => {
    const node = document.createElement('button');
    node.type = 'button';
    node.id = 'operators-' + id;
    node.textContent = text;
    node.onclick = handle;
    area.append(node);
  };
  function capture() {
    if (state?.holder === own) fire(state.recording ? 'stop' : 'record');
    else if (state?.holder === null) fire('claim');
  }
  window.addEventListener('keydown', event => {
    if (root.hidden || event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
        event.target?.matches?.('input, textarea, select, [contenteditable]')) return;
    if (event.code === 'KeyV' && state?.phase === 'filming') capture();
    if (event.code === 'KeyJ' && state?.handoff?.to === own) fire('accept');
  });
  function draw(stamp) {
    animation = 0;
    if (root.hidden || !currentClip || !state?.view) return;
    const frame = sampleOperatorsClip(currentClip, state.now + stamp - clock - state.view.at);
    if (!frame || state.view.clip !== currentClip.id) return;
    onFrame?.(frame);
    const text = 'VHS ' + currentClip.id + ' · ' + (frame.at / 1000).toFixed(1) + ' s · ' +
      frame.events.map(event => event.kind).join(', ');
    if (playback.textContent !== text) playback.textContent = text;
    if (frame.at < currentClip.duration) animation = requestAnimationFrame(draw);
  }
  return {
    update(snapshot, self, language) {
      const visible = snapshot?.mode === 'operators';
      const wasVisible = !root.hidden;
      root.hidden = !visible;
      if (!visible) {
        if (wasVisible) onFrame?.(null);
        room = own = state = key = currentClip = request = null;
        playback.textContent = '';
        result.hidden = true;
        target.hidden = true;
        return;
      }
      if (room && room.game?.round !== snapshot.game?.round) {
        onFrame?.(null);
        currentClip = request = null;
        playback.textContent = '';
        result.hidden = true;
        if (animation) cancelAnimationFrame(animation);
        animation = 0;
      }
      room = snapshot;
      own = self;
      labels = language;
      state = room.game?.operators;
      clock = performance.now();
      const nextKey = JSON.stringify([self, language, room.game?.round, room.owner, room.players.map(({id,name}) => [id,name]),
        state?.phase, state?.holder, state?.recording?.owner, state?.handoff?.to, state?.clips?.map(clip=>[clip.id,clip.reviewers]), state?.target, state?.result]);
      if (key !== nextKey) {
        key = nextKey;
        actions.replaceChildren();
        clips.replaceChildren();
        const hold = state?.holder === self;
        summary.textContent = 'VHS · ' + (state?.recording ? 'REC' : hold ? say('Камера у вас', 'You hold the camera') : say('Операторы', 'Operators'));
        if (state?.phase === 'filming') {
          if (hold || state.holder === null) button(actions, 'record-button', hold
            ? state.recording ? say('Стоп (V)', 'Stop (V)') : say('Запись (V)', 'Record (V)')
            : say('Взять камеру (V)', 'Take camera (V)'), capture);
          if (hold) for (const player of room.players.filter(p => p.id !== self)) {
            const who = player.name || '#' + player.id.slice(0, 4);
            button(actions, 'offer-' + player.id, say('Передать: ', 'Offer: ') + who, () => fire('offer', {target:player.id}));
          }
          if (state.handoff?.to === self) button(actions, 'accept-button', say('Принять (J)', 'Accept (J)'), () => fire('accept'));
          if (room.owner === self) button(actions, 'review-button', say('К просмотру', 'Review footage'), () => fire('review'));
        }
        target.hidden = !state?.target;
        if (state?.target) {
          target.textContent = say('Цель команды: ', 'Team target: ') + state.target.amount +
            say(' условных просмотров', ' simulated views') +
            (state.target.categories ? say(' · категорий: ', ' · categories: ') + state.target.categories : '') +
            (state.target.combinations ? say(' · комбинаций: ', ' · combinations: ') + state.target.combinations : '');
        }
        result.hidden = !state?.result;
        if (state?.result) {
          const stats = state.result;
          result.textContent = say('Итог команды: ', 'Team result: ') + stats.score + say(' очк. · ', ' pt · ') +
            stats.originalEvents + say(' новых событий · ', ' original events · ') +
            stats.simulatedViews + say(' условных просм. · ', ' simulated views · ') +
            stats.teamRequesters + say(' игроков открыли клипы', ' team members opened clips') + ' · ' +
            (stats.editing?.bonus ? say('монтаж +','editing +') + stats.editing.bonus + say(' очк. · ',' pt · ') : '') +
            (stats.targetReached ? say('цель достигнута', 'target reached') : say('цель не достигнута', 'target missed'));
        }
        if (state?.phase === 'review' && room.owner === self && room.players.length >= 2) {
          button(actions,'rematch-button',state.result?.targetReached === false
            ? say('Повторить попытку','Retry target') : say('Новый раунд','Rematch'),()=>fire('rematch'));
        }
        for (const clip of state?.clips ?? []) {
          button(clips, 'clip-' + clip.id, '#' + clip.id + ' · ' + clip.score + ' · ' + clip.views + say(' просм.', ' views'),
            () => fire('play', {clip:clip.id}));
          clips.lastElementChild.title = say('Запросили клип: ', 'Opened by team members: ') + (clip.reviewers ?? 0);
        }
      }
      const id = state?.view?.clip;
      if (id && currentClip?.id !== id) onFrame?.(null);
      if (id && currentClip?.id !== id && (id !== request?.id || clock - request.at > 1250)) {
        request = {id, at:clock};
        fire('clip', {clip:id});
      }
      if (id && currentClip?.id === id && !animation) animation = requestAnimationFrame(draw);
    },
    clip(event) {
      if (!room || event.round !== room.game.round || event.clip?.id !== state?.view?.clip) return;
      currentClip = event.clip;
      if (!animation) animation = requestAnimationFrame(draw);
    },
  };
}
