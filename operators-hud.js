// Neutral match-only controls. No start-screen or lobby markup is owned here.
import {operatorsRules, sampleOperatorsClip} from './operators-round.js';
import {resolve, keyHint} from './key-bindings.js';
import {createOperatorsReviewClock} from './operators-review-clock.js';
import {createOperatorsReplayAudio} from './operators-replay-audio.js';

function tapeTime(milliseconds) {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

export function createOperatorsHud(parent, command, onFrame, onReviewCue, onFaceScreen) {
  const root = document.createElement('details');
  root.id = 'operators-hud';
  root.hidden = true;
  root.open = true;
  const summary = document.createElement('summary');
  const title = document.createElement('strong');
  const timecode = document.createElement('span');
  const handoffClock = document.createElement('small');
  handoffClock.hidden = true;
  summary.append(title, handoffClock, timecode);
  const actions = document.createElement('div');
  actions.className = 'operators-actions';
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
  const receipt = document.createElement('p');
  receipt.className = 'operators-receipt';
  receipt.setAttribute('role', 'status');
  receipt.hidden = true;
  const touch = matchMedia('(pointer:coarse)').matches;
  // When tabbing the strip, Space activates a control rather than jumping.
  root.addEventListener('keydown', event => {
    if (!document.pointerLockElement && (event.code === 'Space' || event.code === 'Enter')) event.stopPropagation();
  });
  const progress = document.createElement('progress');
  progress.hidden = true;
  const centre = document.createElement('button');
  centre.id = 'operators-face-screen';
  centre.type = 'button';
  centre.hidden = true;
  centre.onclick = () => onFaceScreen?.();
  root.append(summary, target, actions, receipt, hint, result, clips, playback, progress, centre);
  parent.append(root);
  let room, own, labels = 'ru', state, key, currentClip, request, animation;
  const reviewClock = createOperatorsReviewClock();
  const reviewAudio = onReviewCue ? createOperatorsReplayAudio() : null;
  if (reviewAudio) document.addEventListener('visibilitychange', () => {
    if (document.hidden) reviewAudio.silence();
  });
  const say = (ru, en) => labels === 'en' ? en : ru;
  const category = kind => ({
    stunt:say('Прыжок','Jump'), comedy:say('Эмоция','Emote'), door:say('Дверь','Door'),
    creature:say('Силуэт','Figure'), anomaly:say('Аномалия','Anomaly'),
  })[kind] ?? kind;
  const seconds = ms => labels === 'en' ? (ms / 1000).toFixed(1) + ' s'
    : (ms / 1000).toFixed(1).replace('.', ',') + ' с';
  // Filming snapshots already carry the room clock and the private offer.
  // Never start a client countdown or report an accepted command optimistically.
  let receiptUntil = 0;
  function note(text, problem = false) {
    receiptUntil = state.now + 2100;
    receipt.hidden = false;
    receipt.dataset.problem = String(problem);
    receipt.textContent = text;
  }
  function fire(type, extra) {
    const sent = command(type, extra);
    if (sent === false && type !== 'clip') note(say('Команда не отправлена. Попробуй ещё раз.', 'Could not send. Try again.'), true);
    return sent;
  }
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
      const keyLabel = / \(([^()]{1,8})\)$/.exec(text);
      const label = keyLabel ? text.slice(0,keyLabel.index) : text;
      if (node.textContent !== label) node.textContent = label;
      if (keyLabel) node.dataset.key = keyLabel[1];
      else delete node.dataset.key;
      node.setAttribute('aria-label',text);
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
    if (root.hidden || !document.getElementById('resume').hidden || document.querySelector('dialog[open], #item-wheel:not([hidden])') ||
        event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
        event.target?.matches?.('input, textarea, select, [contenteditable]')) return;
    if (state?.phase !== 'filming') return;
    const code = resolve(event.code);
    if (code === 'KeyV') capture();
    if (code === 'KeyH' && state.holder === own && state.takeCount < operatorsRules.maxClips) fire('nearest');
    if (code === 'KeyJ' && state.handoff?.to === own) fire('accept');
    if (code === 'KeyP' && room.owner === own) fire('review');
  });
  function draw(stamp) {
    animation = 0;
    if (root.hidden || !state?.view) return;
    const position = reviewClock.position(stamp);
    if (currentClip?.id !== state.view.clip || position === null) {
      const text = currentClip?.id !== state.view.clip ? say('Загрузка записи…', 'Loading tape…')
        : say('Синхронный просмотр через ', 'Shared playback in ') + Math.max(1, Math.ceil(-reviewClock.elapsed(stamp) / 1000)) + say(' с', ' s');
      if (playback.textContent !== text) playback.textContent = text;
      if (currentClip?.id === state.view.clip) animation = requestAnimationFrame(draw);
      return;
    }
    const frame = sampleOperatorsClip(currentClip, position);
    if (!frame || state.view.clip !== currentClip.id) return;
    onFrame?.(frame);
    const cue = reviewAudio?.advance(currentClip, frame.at, stamp, !document.hidden);
    if (cue) onReviewCue(cue);
    if (progress.hidden) progress.hidden = false;
    if (progress.max !== currentClip.duration) progress.max = currentClip.duration;
    // The scene still receives every sampled frame. Only the small transport
    // meter is quantized; always show the actual first and final positions.
    const tick = frame.at === currentClip.duration ? frame.at : Math.floor(frame.at / 50) * 50;
    if (progress.value !== tick) progress.value = tick;
    if (!root.classList.contains('playing') && frame.at < currentClip.duration &&
        (actions.contains(document.activeElement) || clips.contains(document.activeElement))) {
      summary.focus({preventScroll:true});
    }
    root.classList.toggle('playing', frame.at < currentClip.duration);
    const notes = currentClip.shots === 1 && frame.at === currentClip.duration ?
      currentClip.events.filter(e => e.points > 0).map(e => category(e.kind) + ' +' + e.points +
        (e.featured ? say(' · тема',' · theme') : '') + (e.variety ? say(' · разнообразие',' · variety') : '') +
        (e.relay ? say(' · смена оператора',' · new operator') : '')).join(' / ') : '';
    const text = (state.view.cut ? say('Дуэт ', 'Duet ') + state.view.cut + '/2 · ' : '') + 'VHS ' + currentClip.id + ' · ' + seconds(frame.at) + ' / ' +
      seconds(currentClip.duration) + '  ' +
      (notes || frame.events.filter(event => frame.at - event.at < 1200).map(event => category(event.kind)).join(' · '));
    if (playback.textContent !== text) playback.textContent = text;
    if (frame.at < currentClip.duration) animation = requestAnimationFrame(draw);
  }
  return {
    update(snapshot, self, language) {
      const visible = snapshot?.mode === 'operators' && !!snapshot.game?.operators;
      const wasVisible = !root.hidden;
      if (wasVisible !== visible) root.hidden = !visible;
      if (!visible) {
        if (wasVisible) onFrame?.(null);
        if (animation) cancelAnimationFrame(animation);
        animation = 0;
        root.classList.remove('playing');
        progress.hidden = true;
        room = own = state = key = currentClip = request = null;
        reviewClock.clear();
        reviewAudio?.clear();
        playback.textContent = '';
        result.hidden = true;
        target.hidden = true;
        return;
      }
      const fresh = !wasVisible || room.game?.round !== snapshot.game?.round || state?.phase !== snapshot.game.operators.phase;
      if (fresh) {
        receipt.hidden = true;
        root.open = true;
        progress.hidden = true;
        root.classList.remove('playing');
        onFrame?.(null);
        currentClip = request = null;
        reviewClock.clear();
        reviewAudio?.clear();
        playback.textContent = '';
        result.hidden = true;
        if (animation) cancelAnimationFrame(animation);
        animation = 0;
      }
      const previous = fresh ? null : state;
      room = snapshot;
      own = self;
      labels = language;
      state = room.game?.operators;
      const clock = performance.now();
      const newPlayback = reviewClock.observe(state.view, state.now, clock);
      if (!state.view) reviewAudio?.clear();
      else if (newPlayback) reviewAudio?.observe(state.view, state.now);
      const review = state.phase === 'review';
      const brief = state.assignment;
      const seat = room.game.screeningSeat;
      const take = state.takeCount ?? 0;
      const tapeFull = take >= operatorsRules.maxClips;
      const offer = state.handoff;
      const incoming = offer?.to === self;
      if (!receipt.hidden && (state.now >= receiptUntil || offer || previous?.recording == null && state.recording)) receipt.hidden = true;
      if (incoming && previous?.handoff?.expires !== offer.expires) root.open = true;
      if (offer) {
        const left = Math.max(0, Math.ceil((offer.expires - state.now) / 1000));
        const countdown = (incoming ? '← ' : '→ ') + left + say(' с', ' s');
        if (handoffClock.textContent !== countdown) handoffClock.textContent = countdown;
      }
      if (handoffClock.hidden !== !offer) handoffClock.hidden = !offer;
      if (previous?.handoff && !offer && state.holder === previous.handoff.to) {
        note(state.holder === self ? say('Камера у тебя', 'You have the camera') : say('Камера передана', 'Camera passed'));
      } else if (previous?.handoff && !offer && state.now > previous.handoff.expires) {
        note(say('Время передачи истекло', 'Handoff expired'), true);
      } else if (!offer && previous?.recording?.owner === self && !state.recording) {
        if (take > previous.takeCount) {
          const gained = brief ? brief.views - (previous.assignment?.views ?? 0) : 0;
          note(say('Сохранён дубль ', 'Saved take ') + String(take).padStart(2, '0') +
            (gained ? say('  +', '  +') + gained + say(' просмотров', ' views')
              : brief ? say('  ·  без очков', '  ·  no points') : ''));
        }
        else note(say('Дубль не сохранён. Снимай от 0,5 с.', 'No take saved. Film for at least 0.5 s.'), true);
      }
      const timer = review ? (take ? say('Дубли','Takes') + ' · ' + take : '—') :
        (state.recording ? tapeTime(operatorsRules.clipMs - state.recording.elapsed) + ' / ' : '') +
        tapeTime(state.deadline - state.now) + ' · ' + take + '/' + operatorsRules.maxClips;
      if (timecode.textContent !== timer) timecode.textContent = timer;
      // H/J/P are fixed shortcuts, unless a saved binding has taken the key.
      const shortcut = letter => !touch && resolve('Key' + letter) === 'Key' + letter ? letter : '';
      const pass = shortcut('H'), accept = shortcut('J'), finish = shortcut('P');
      const record = touch ? '' : keyHint('V', labels), emote = touch ? '' : keyHint('B', labels);
      const nextKey = JSON.stringify([self, language, pass, accept, finish, record, emote, room.game?.round, room.owner, room.players.map(({id,name}) => [id,name]),
        state.phase, seat, take, state.duet, state.framed, state.locked, state.holder, state.recording?.owner, state.device, state.passing, state.view?.clip, state?.handoff?.to, state?.clips?.map(clip=>[clip.id,clip.reviewers]), state?.target, state?.result, brief, seat]);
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
        centre.hidden = !review || !seat;
        centre.textContent = say('К экрану', 'Face screen');
        root.dataset.role = hold ? 'lens' : 'cast';
        root.dataset.state = review ? 'review' : state.recording ? 'rec' : 'standby';
        root.dataset.finder = !review && hold && (state.device === 'raised' || state.recording) ? 'raised' : '';
        root.dataset.handoff = !offer ? '' : incoming ? 'in' : 'out';
        root.style.setProperty('--tape-fill', 100 * take / operatorsRules.maxClips + '%');
        root.style.setProperty('--tape-slot', 100 / operatorsRules.maxClips + '%');
        title.textContent = review ? (seat ? say('ЗАЛ 305', 'ROOM 305') : 'VHS  /  PLAY') :
          (state.recording ? 'REC' : 'VHS-C') + '   ' + (incoming ? say('Прими камеру', 'Accept camera')
            : hold ? say('Оператор', 'Camera') : owner);
        timecode.title = review ? say('Сохранённые дубли', 'Saved takes') :
          (state.recording ? say('Остаток дубля / ', 'Take left / ') : '') + say('Остаток раунда · дубли', 'Round left · takes');

        const jump = say('прыжок', 'a jump');
        const gesture = say('эмоцию', 'an emote');
        const subject = brief?.kinds.includes('stunt') ? gesture : brief?.kinds.includes('comedy') ? jump
          : brief?.featured === 'stunt' ? jump : gesture;
        const cast = say('Прыгни или покажи эмоцию', 'Jump or emote') + keySuffix(emote);
        if (review) hint.textContent = !take ? say('Нет дублей · записывай от 0,5 с', 'No takes · record at least 0.5 s') :
          seat ? say('Потяни кадр, чтобы осмотреться', 'Drag to look around') : '';
        else if (tapeFull) hint.textContent = say('Кассета заполнена', 'Tape full');
        else if (offer) hint.textContent = hold ? say('Ждём ', 'Waiting for ') + name(offer.to)
          : name(offer.from) + say(' передаёт камеру', ' offers the camera');
        else if (!state.holder) hint.textContent = say('Камера свободна', 'Camera available');
        else if (!hold) hint.textContent = state.recording && !state.framed ?
          say('Вернись в кадр', 'Step into frame') : cast;
        else if (brief && brief.angles === 2 && brief.kinds.length >= 2 && brief.views >= state.target.amount)
          hint.textContent = say('Готово к показу в 305', 'Ready to screen in 305');
        else if (state.recording) hint.textContent = !state.framed ? say('Поймай напарника в кадр', 'Frame your partner')
          : state.locked ? say('Держи кадр. Следи за фоном.', 'Hold still. Watch the background.')
          : say('В кадре  ·  сними ', 'In frame  ·  film ') + subject;
        else if (brief?.angleCue === 'move') hint.textContent = say('Передай камеру или отойди на 3 м', 'Pass the camera or move 3 m');
        else if (brief?.angleCue === 'reverse') hint.textContent = say('Сними первого оператора', 'Film the first operator');
        else if (brief && !brief.kinds.length) hint.textContent = say('Бонус за ', 'Bonus for ') + subject;
        else if (brief) hint.textContent = say('Сними ', 'Film ') + subject + say('  ·  удержи кадр', '  ·  hold the shot');
        else hint.textContent = say('Сними прыжок или эмоцию', 'Film a jump or emote');
        hint.hidden = !hint.textContent;
        if (state?.phase === 'filming') {
          if (!tapeFull && (hold || state.holder === null)) {
            const label = hold ? state.recording ? say('Стоп','Stop') : say('Запись','Record') : say('Взять','Claim');
            button(actions, 'record-button', label + keySuffix(record), capture);
          }
          if (hold && !state.recording && !state.handoff && state.device) {
            const raised = state.device === 'raised';
            const stowed = state.device === 'stowed';
            button(actions, 'raise-button', raised ? say('Опустить','Lower') : say('Видоискатель','Finder'),
              () => fire('device', {target: raised ? 'held' : 'raised'}));
            if (!raised) button(actions, 'stow-button', stowed ? say('Достать','Take out') : say('Убрать','Stow'),
              () => fire('device', {target: stowed ? 'held' : 'stowed'}));
          }
          if (hold && !tapeFull) for (const player of room.players.filter(p => p.id !== self)) {
            const who = name(player.id);
            button(actions, 'offer-' + player.id, (room.players.length === 2 ? say('Передать','Pass') + keySuffix(pass) : say('Передать → ', 'Pass → ') + who), () => fire('offer', {target:player.id}));
          }
          if (state.handoff?.to === self) button(actions, 'accept-button', say('Принять', 'Accept') + keySuffix(accept), () => fire('accept'));
          if (room.owner === self) button(actions, 'review-button', say('К просмотру', 'Review') + keySuffix(finish), () => fire('review'));
        }
        target.hidden = review || !state?.target;
        if (state?.target) {
          const amount = state.target.amount;
          target.textContent = brief ?
            brief.views + '/' + amount + say(' просм.', ' views') + '    ' +
            say('Сюжеты ', 'Scenes ') + Math.min(brief.required,brief.kinds.length) + '/' + brief.required +
            '    ' + say('Ракурсы ', 'Angles ') + brief.angles + '/2' :
            say('Цель ', 'Target ') + amount + say(' просмотров', ' views');
        }
        result.hidden = !review || !state.result;
        if (review && state.result) {
          const stats = state.result;
          result.dataset.reached = String(stats.targetReached);
          result.textContent = (stats.targetReached ? say('Цель достигнута', 'Target reached') :
            say('Цель не достигнута', 'Target missed')) + '   ' + stats.simulatedViews + '/' + state.target.amount +
            say(' просм.', ' views') + (brief ? '   ' + say('Ракурсы ', 'Angles ') + brief.angles + '/2' : '');
        }
        if (state?.phase === 'review' && room.owner === self && room.players.length >= 2) {
          button(actions,'rematch-button',state.result?.targetReached === false
            ? say('Ещё дубль','Retry target') : say('Новый раунд','Rematch'),()=>fire('rematch'));
        }
        if (review && state.duet) {
          button(actions, 'duet', say('Дуэт','Duet'), () => fire('duet'));
        }
        if (review && state.result?.score > 0) {
          button(actions, 'highlight', say('Лучший момент', 'Highlight'),
            () => fire('highlight', {clip:state.result.bestClip}));
        }
        for (const clip of state?.clips ?? []) {
          const best = state.result?.bestClip === clip.id && clip.score > 0;
          const reason = key => ({
            short:say('слишком короткий кадр','not held long enough'),
            repeat:say('повтор','repeat'),
            ambient:say('фон','ambience'),
          })[key] ?? key;
          const kinds = clip.notes ? [
            ...clip.notes.points.map(([kind,points]) => category(kind) + ' +' + points),
            ...clip.notes.reasons.map(reason),
          ].join(' · ') || say('нет действия в кадре','no action in shot') : (clip.kinds ?? []).map(category).join(' + ');
          const takeButton = button(clips, 'clip-' + clip.id, (best ? '★ ' : '') + String(clip.id).padStart(2,'0') + '   ' + seconds(clip.duration) + '   ·   ' + clip.views + say(' просм.', ' views'),
            () => fire('play', {clip:clip.id}));
          takeButton.setAttribute('aria-pressed', String(state.view?.clip === clip.id));
          takeButton.setAttribute('aria-label', takeButton.textContent + ' · ' + kinds);
          takeButton.title = kinds + ' · ' + say('Запросили клип: ', 'Opened by team members: ') + (clip.reviewers ?? 0);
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
