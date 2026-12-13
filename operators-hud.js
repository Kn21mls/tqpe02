// Neutral match-only controls. No start-screen or lobby markup is owned here.
import {operatorsRules, sampleOperatorsClip} from './operators-round.js';
import {resolve, keyHint} from './key-bindings.js';
import {createOperatorsReviewClock} from './operators-review-clock.js';

function tapeTime(milliseconds) {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

export function createOperatorsHud(parent, command, onFrame) {
  const root = document.createElement('details');
  root.id = 'operators-hud';
  root.hidden = true;
  root.open = true;
  const summary = document.createElement('summary');
  const title = document.createElement('strong');
  const timecode = document.createElement('span');
  summary.append(title, timecode);
  const actions = document.createElement('div');
  const clips = document.createElement('div');
  clips.className = 'operators-takes';
  const playback = document.createElement('output');
  // A playback clock is not a live announcement at display refresh rate.
  playback.setAttribute('aria-live', 'off');
  const target = document.createElement('p');
  target.id = 'operators-team-target';
  target.hidden = true;
  const result = document.createElement('p');
  result.id = 'operators-team-result';
  result.hidden = true;
  const hint = document.createElement('p');
  hint.className = 'operators-cue';
  const touch = matchMedia('(pointer:coarse)').matches;
  // When tabbing the strip, Space activates a control rather than jumping.
  root.addEventListener('keydown', event => {
    if (!document.pointerLockElement && (event.code === 'Space' || event.code === 'Enter')) event.stopPropagation();
  });
  const progress = document.createElement('progress');
  progress.hidden = true;
  root.append(summary, target, actions, hint, result, clips, playback, progress);
  parent.append(root);
  let room, own, labels = 'ru', state, key, currentClip, request, animation;
  const reviewClock = createOperatorsReviewClock();
  const say = (ru, en) => labels === 'en' ? en : ru;
  const category = kind => ({
    stunt:say('Прыжок','Jump'), comedy:say('Эмоция','Emote'), door:say('Дверь','Door'),
    creature:say('Силуэт','Figure'), anomaly:say('Аномалия','Anomaly'),
  })[kind] ?? kind;
  const fire = (type, extra) => command(type, extra);
  // Keep the same native buttons across snapshots. A focus lock change can
  // land between pointerdown/up, or while a keyboard player is on a take.
  function controls() {
    const previous = new Map([...actions.children, ...clips.children].map(node => [node.id, node]));
    const ordered = new Map([[actions, []], [clips, []]]);
    const focused = document.activeElement;
    const wasControl = actions.contains(focused) || clips.contains(focused);
    function button(area, id, text, handle) {
      const key = 'operators-' + id;
      const node = previous.get(key) ?? document.createElement('button');
      previous.delete(key);
      node.type = 'button';
      node.id = key;
      if (node.textContent !== text) node.textContent = text;
      node.onclick = handle;
      ordered.get(area).push(node);
      return node;
    }
    function sync() {
      for (const node of previous.values()) node.remove();
      for (const [area, nodes] of ordered) nodes.forEach((node, index) => {
        if (area.children[index] !== node) area.insertBefore(node, area.children[index] ?? null);
      });
      if (wasControl && document.activeElement !== focused) {
        (focused.isConnected ? focused : summary).focus({preventScroll:true});
      }
    }
    return {button, sync};
  }
  function capture() {
    if (state?.holder === own) {
      if (state.recording || state.takeCount < operatorsRules.maxClips) fire(state.recording ? 'stop' : 'record');
    }
    else if (state?.holder === null) fire('claim');
  }
  window.addEventListener('keydown', event => {
    if (root.hidden || !document.getElementById('resume').hidden || document.querySelector('dialog[open]') ||
        event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
        event.target?.matches?.('input, textarea, select, [contenteditable]')) return;
    if (state?.phase !== 'filming') return;
    const code = resolve(event.code);
    if (code === 'KeyV') capture();
    if (code === 'KeyH' && state.holder === own) fire('nearest');
    if (code === 'KeyJ' && state.handoff?.to === own) fire('accept');
    if (code === 'KeyP' && room.owner === own) fire('review');
  });
  function draw(stamp) {
    animation = 0;
    if (root.hidden || !state?.view) return;
    const position = reviewClock.position(stamp);
    if (currentClip?.id !== state.view.clip || position === null) {
      const text = currentClip?.id !== state.view.clip ? say('Загрузка записи…', 'Loading tape…')
        : say('Синхронный просмотр через ', 'Shared playback in ') + Math.max(1, Math.ceil(-reviewClock.elapsed(stamp) / 1000)) + ' s';
      if (playback.textContent !== text) playback.textContent = text;
      if (currentClip?.id === state.view.clip) animation = requestAnimationFrame(draw);
      return;
    }
    const frame = sampleOperatorsClip(currentClip, position);
    if (!frame || state.view.clip !== currentClip.id) return;
    onFrame?.(frame);
    progress.hidden = false;
    progress.max = currentClip.duration;
    progress.value = frame.at;
    if (!root.classList.contains('playing') && frame.at < currentClip.duration &&
        (actions.contains(document.activeElement) || clips.contains(document.activeElement))) {
      summary.focus({preventScroll:true});
    }
    root.classList.toggle('playing', frame.at < currentClip.duration);
    const text = (state.view.cut ? say('Дуэт ', 'Duet ') + state.view.cut + '/2 · ' : '') + 'VHS ' + currentClip.id + ' · ' + (frame.at / 1000).toFixed(1) + ' s · ' +
      (currentClip.duration / 1000).toFixed(1) + ' s  ' +
      frame.events.filter(event => frame.at - event.at < 1200).map(event => category(event.kind)).join(' · ');
    if (playback.textContent !== text) playback.textContent = text;
    if (frame.at < currentClip.duration) animation = requestAnimationFrame(draw);
  }
  return {
    update(snapshot, self, language) {
      const visible = snapshot?.mode === 'operators' && !!snapshot.game?.operators;
      const wasVisible = !root.hidden;
      root.hidden = !visible;
      if (!visible) {
        if (wasVisible) onFrame?.(null);
        if (animation) cancelAnimationFrame(animation);
        animation = 0;
        root.classList.remove('playing');
        progress.hidden = true;
        room = own = state = key = currentClip = request = null;
        reviewClock.clear();
        playback.textContent = '';
        result.hidden = true;
        target.hidden = true;
        return;
      }
      if (!wasVisible || room.game?.round !== snapshot.game?.round || state?.phase !== snapshot.game.operators.phase) {
        root.open = true;
        progress.hidden = true;
        root.classList.remove('playing');
        onFrame?.(null);
        currentClip = request = null;
        reviewClock.clear();
        playback.textContent = '';
        result.hidden = true;
        if (animation) cancelAnimationFrame(animation);
        animation = 0;
      }
      room = snapshot;
      own = self;
      labels = language;
      state = room.game?.operators;
      const clock = performance.now();
      const newPlayback = reviewClock.observe(state.view, state.now, clock);
      const review = state.phase === 'review';
      const take = state.takeCount ?? 0;
      const tapeFull = take >= operatorsRules.maxClips;
      const timer = review ? (take ? say('Дубли','Takes') + ' · ' + take : '—') :
        (state.recording ? tapeTime(operatorsRules.clipMs - state.recording.elapsed) + ' / ' : '') +
        tapeTime(state.deadline - state.now) + ' · ' + take + '/' + operatorsRules.maxClips;
      if (timecode.textContent !== timer) timecode.textContent = timer;
      // H/J/P are fixed shortcuts, unless a saved binding has taken the key.
      const shortcut = letter => !touch && resolve('Key' + letter) === 'Key' + letter ? letter : '';
      const pass = shortcut('H'), accept = shortcut('J'), finish = shortcut('P');
      const record = touch ? '' : keyHint('V', labels), emote = touch ? '' : keyHint('B', labels);
      const nextKey = JSON.stringify([self, language, pass, accept, finish, record, emote, room.game?.round, room.owner, room.players.map(({id,name}) => [id,name]),
        state.phase, take, state.duet, state.framed, state.locked, state.holder, state.recording?.owner, state.device, state.passing, state.view?.clip, state?.handoff?.to, state?.clips?.map(clip=>[clip.id,clip.reviewers]), state?.target, state?.result]);
      if (key !== nextKey) {
        key = nextKey;
        const {button, sync} = controls();
        const keySuffix = value => value ? ' (' + value + ')' : '';
        progress.setAttribute('aria-label', say('Просмотр дубля', 'Take playback'));
        const hold = state?.holder === self;
        const name = id => room.players.find(p => p.id === id)?.name || say('Игрок ', 'Player ') +
          (room.players.findIndex(p => p.id === id) + 1);
        const owner = hold ? say('Камера у вас', 'Your camera')
          : state.holder ? name(state.holder) : say('Камера свободна','Camera available');
        root.dataset.state = review ? 'review' : state.recording ? 'rec' : 'standby';
        root.dataset.finder = !review && hold && (state.device === 'raised' || state.recording) ? 'raised' : '';
        title.textContent = review ? 'NIS TUBE  /  VHS' : (state.recording ? '● REC' : 'VHS') + ' · ' + owner;
        const range = operatorsRules.handoffMetres.toLocaleString(labels === 'en' ? 'en' : 'ru');
        hint.textContent = review ? (take
          ? say('Выбери дубль. Его увидит вся команда.', 'Pick a take to play it for everyone.')
          : say('Нет дублей. Снимай не меньше 0,5 с.', 'No takes. Record for at least 0.5 s.'))
          : tapeFull ? (room.owner === self ? say('Кассета заполнена. Перейди к просмотру.', 'Tape full. Start the review.')
            : say('Кассета заполнена. Просмотр начнёт ведущий.', 'Tape full. The host starts the review.'))
          : state.handoff ? (hold ? say('Ждём ответ · ', 'Waiting for ') + name(state.handoff.to)
            : say('Прими телефон рядом с оператором', 'Stay close and accept the phone'))
          : hold && state.recording ? (!state.framed ? say('Найди напарника в кадре','Frame a teammate') :
            state.locked ? say('Фокус пойман · сними трюк','Locked · capture a stunt') :
              say('Удерживай напарника в кадре 3 с','Keep a teammate in frame for 3s'))
          : hold ? (pass ? pass + ' · ' : '') + say('Передача в пределах ', 'Pass within ') + range +
            say(' м, без преград', ' m, with a clear view')
          : state.holder === null ? say('Возьми телефон, чтобы начать съёмку', 'Claim the phone to start filming')
          : say('Попади в кадр: прыгни или покажи эмоцию', 'Step into shot: jump or emote') + keySuffix(emote);
        hint.hidden = !hint.textContent;
        if (state?.phase === 'filming') {
          if (!tapeFull && (hold || state.holder === null)) {
            const label = hold ? state.recording ? say('Стоп','Stop') : say('Запись','Record') : say('Взять','Claim');
            button(actions, 'record-button', label + keySuffix(record), capture);
          }
          if (hold && !state.recording && !state.handoff && state.device) {
            const raised = state.device === 'raised';
            const stowed = state.device === 'stowed';
            button(actions, 'raise-button', raised ? say('Опустить','Lower') : say('Поднять телефон','Raise phone'),
              () => fire('device', {target: raised ? 'held' : 'raised'}));
            if (!raised) button(actions, 'stow-button', stowed ? say('Достать','Take out') : say('Убрать','Stow'),
              () => fire('device', {target: stowed ? 'held' : 'stowed'}));
          }
          if (hold && !tapeFull) for (const player of room.players.filter(p => p.id !== self)) {
            const who = name(player.id);
            button(actions, 'offer-' + player.id, say('Передать → ', 'Pass → ') + who, () => fire('offer', {target:player.id}));
          }
          if (state.handoff?.to === self) button(actions, 'accept-button', say('Принять', 'Accept') + keySuffix(accept), () => fire('accept'));
          if (room.owner === self) button(actions, 'review-button', say('К просмотру', 'Review') + keySuffix(finish), () => fire('review'));
        }
        target.hidden = review || !state?.target;
        if (state?.target) {
          target.textContent = say('Цель · ', 'Target · ') + state.target.amount + say(' усл. просмотров', ' simulated views') +
            (state.duet ? say(' · ✓ Дуэт',' · ✓ Duet') : take && !tapeFull && !state.recording ?
              say(' · Дуэт: снимите трюки друг друга, передав камеру',' · Duet: swap cameras and film each other’s stunts') : '');
        }
        result.hidden = !state?.result;
        if (state?.result) {
          const stats = state.result;
          result.textContent = stats.simulatedViews + '/' + state.target.amount + say(' усл. просмотров · ', ' simulated views · ') +
            stats.score + say(' очк. · ', ' pt · ') + say('События ', 'Events ') + stats.originalEvents +
            say(' · Открыли ', ' · Opened by ') + stats.teamRequesters + ' · ' +
            (stats.targetReached ? say('цель достигнута', 'target reached') : say('цель не достигнута', 'target missed'));
        }
        if (state?.phase === 'review' && room.owner === self && room.players.length >= 2) {
          button(actions,'rematch-button',state.result?.targetReached === false
            ? say('Повторить попытку','Retry target') : say('Новый раунд','Rematch'),()=>fire('rematch'));
        }
        if (review && state.duet) {
          button(actions, 'duet', say('▶ Дуэт · два ракурса','▶ Duet · reverse shot'), () => fire('duet'));
        }
        if (review && state.result?.score > 0) {
          button(actions, 'highlight', say('▶ Лучший момент', '▶ Highlight'),
            () => fire('highlight', {clip:state.result.bestClip}));
        }
        for (const clip of state?.clips ?? []) {
          const best = state.result?.bestClip === clip.id && clip.score > 0;
          const kinds = (clip.kinds ?? []).map(category).join(' + ');
          const takeButton = button(clips, 'clip-' + clip.id, (best ? '★ ' : '') + '#' + clip.id + ' · ' +
            clip.score + say(' очк. · ', ' pts · ') +
            clip.views + say(' просм.', ' views') + ' · ' + (clip.duration / 1000).toFixed(1) + ' s' + (kinds ? ' / ' + kinds : ''),
            () => fire('play', {clip:clip.id}));
          takeButton.setAttribute('aria-pressed', String(state.view?.clip === clip.id));
          takeButton.title = say('Запросили клип: ', 'Opened by team members: ') + (clip.reviewers ?? 0);
        }
        sync();
      }
      const id = state?.view?.clip;
      if (id && newPlayback) {
        onFrame?.(null);
        progress.hidden = true;
        root.classList.remove('playing');
        if (animation) cancelAnimationFrame(animation);
        animation = requestAnimationFrame(draw);
      }
      if (id && currentClip?.id !== id && (id !== request?.id || clock - request.at > 1250)) {
        request = {id, at:clock};
        fire('clip', {clip:id});
      }
      if (id && currentClip?.id === id && !animation && (progress.hidden || progress.value < currentClip.duration)) {
        animation = requestAnimationFrame(draw);
      }
    },
    clip(event) {
      if (!room || event.round !== room.game.round || event.clip?.id !== state?.view?.clip) return;
      currentClip = event.clip;
      if (!animation) animation = requestAnimationFrame(draw);
    },
  };
}
