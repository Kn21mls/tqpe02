import {bindingLabel, keyHint} from './key-bindings.js';

export const guideStorageKey = 'nis-context-guide-v1';
const lessons = ['move', 'look', 'door', 'furniture', 'inventory', 'activities', 'camera'];
const cueDuration = 8500;

export function createGuideProgress(storage) {
  let disabled = false;
  const done = new Set();
  try {
    const saved = JSON.parse(storage?.getItem(guideStorageKey) ?? 'null');
    disabled = saved?.disabled === true;
    for (const id of lessons) if (Array.isArray(saved?.done) && saved.done.includes(id)) done.add(id);
  } catch { /* Storage is optional (blocked permissions/private browsing). */ }
  const save = () => {
    try { storage?.setItem(guideStorageKey, JSON.stringify({disabled, done:[...done]})); } catch {}
  };
  return {
    wants: id => !disabled && lessons.includes(id) && !done.has(id),
    get enabled() { return !disabled; },
    get doneCount() { return done.size; },
    observe(id) {
      if (!this.wants(id)) return false;
      done.add(id);
      save();
      return true;
    },
    skip() { disabled = true; save(); },
    repeat() { disabled = false; done.clear(); save(); },
  };
}

// Wait for an actual affordance rather than handing the player a checklist.
export function guideCandidate({solo, camera, context, inventory, activities, seconds}, available) {
  if (camera && available('camera')) return 'camera';
  if (!solo) return '';
  if ((context === 'door' || context === 'furniture') && available(context)) return context;
  if (available('move')) return 'move';
  if (available('look')) return 'look';
  // Existing contextual HUD wins over optional exploration instructions.
  if (context && context !== 'inventory') return '';
  if (inventory && seconds >= 7 && available('inventory')) return 'inventory';
  if (activities && seconds >= 14 && available('activities')) return 'activities';
  return '';
}

function texts(id, touch, lang, stick) {
  const en = lang === 'en';
  const movement = ['forward', 'left', 'back', 'right'].map(action => bindingLabel(action, lang)).join(' ');
  const items = bindingLabel('items', lang);
  const use = bindingLabel('use', lang);
  const phone = keyHint('V', lang);
  const lines = {
    move: touch ? ['Левым стиком можно идти.', 'Use the left stick to walk.']
      : [`${movement} или стрелки — ходьба.`, `${movement} or arrows to move.`],
    look: touch ? (stick
      ? ['Смахни по сцене или двигай правый стик.', 'Swipe the scene or move the right stick.']
      : ['Проведи пальцем по сцене, чтобы осмотреться.', 'Swipe the scene to look around.'])
      : ['Кликни по сцене и двигай мышью, чтобы осмотреться.', 'Click the scene and move the mouse to look around.'],
    door: touch ? ['Направь взгляд на дверь и коснись кнопки «Дверь».', 'Face the door and tap the Door button.']
      : [`Смотри на дверь и нажми ${use}.`, `Face the door and press ${use}.`],
    furniture: touch ? ['Удерживай действие и веди мебель стиком.', 'Hold the action button and move the furniture with the stick.']
      : ['Удерживай ЛКМ и двигайся, чтобы сдвинуть мебель.', 'Hold LMB and walk to move the furniture.'],
    inventory: touch ? ['Кнопка «Предметы» открывает выбор.', 'Tap Items to open the item wheel.']
      : [`Удерживай ${items}, чтобы выбрать предмет.`, `Hold ${items} to choose an item.`],
    activities: touch ? ['В паузе → «Испытания»: теннис, баскетбол и флип.', 'Open Pause → Challenges for tennis, basketball and Bottle Flip.']
      : ['Esc → «Испытания»: теннис, баскетбол и флип.', 'Esc → Challenges: tennis, basketball and Bottle Flip.'],
    camera: touch ? ['Наведи телефон на действие и нажми «Запись».', 'Aim the phone at the action and tap Record.']
      : [`Наведи телефон на действие. ${phone} — начать запись.`, `Aim the phone at the action. ${phone} starts recording.`],
  };
  return lines[id]?.[Number(en)] ?? '';
}

export function mountGameGuide(root, options) {
  let storage;
  try { storage = localStorage; } catch {}
  const progress = createGuideProgress(storage);
  const prompt = document.createElement('aside');
  prompt.id = 'contextGuide';
  prompt.className = 'context-guide';
  prompt.hidden = true;
  const tag = document.createElement('strong');
  const line = document.createElement('span');
  line.setAttribute('role', 'status');
  prompt.append(tag, line);
  root.append(prompt);

  const controls = document.createElement('fieldset');
  controls.className = 'context-guide-settings';
  const title = document.createElement('legend');
  const note = document.createElement('p');
  note.className = 'setting-note';
  note.setAttribute('role', 'status');
  const actions = document.createElement('div');
  const skip = document.createElement('button');
  const repeat = document.createElement('button');
  skip.id = 'guide-skip';
  repeat.id = 'guide-repeat';
  for (const button of [skip, repeat]) { button.type = 'button'; button.className = 'ghost'; actions.append(button); }
  controls.append(title, note, actions);
  (options.querySelector('.settings-board') ?? options).append(controls);

  let lang = 'ru', current = '', context = '', showingUntil = 0, startAt = null, active = false;
  let touch = false, stick = false;
  const seen = new Set();
  let message = 'default';
  const say = (ru, en) => lang === 'en' ? en : ru;
  function paintSettings() {
    title.textContent = say('Подсказки новичку', 'First-time tips');
    note.textContent = message === 'reset'
      ? say('Подсказки начнутся при возвращении в игру.', 'Tips restart when you return to play.')
      : progress.enabled
        ? say('Короткие подсказки появляются по мере игры.', 'Short tips appear as you play.')
        : say('Подсказки отключены.', 'Tips are off.');
    skip.textContent = say('Пропустить подсказки', 'Skip tips');
    repeat.textContent = say('Начать подсказки заново', 'Restart tips');
    skip.disabled = !progress.enabled;
  }
  function paintPrompt() {
    const label = texts(current, touch, lang, stick);
    if (line.textContent !== label) line.textContent = label;
  }
  function hide() {
    current = '';
    if (!prompt.hidden) prompt.hidden = true;
  }
  skip.onclick = () => {
    progress.skip();
    message = 'default';
    hide();
    repeat.focus({preventScroll:true});
    paintSettings();
  };
  repeat.onclick = () => {
    progress.repeat();
    message = 'reset';
    seen.clear();
    startAt = null;
    showingUntil = 0;
    hide();
    paintSettings();
  };
  window.addEventListener('nis:interactAvailable', event => { context = event.detail?.kind ?? ''; });
  paintSettings();

  return {
    localize(language) {
      lang = language;
      tag.textContent = say('Памятка', 'Field note');
      paintSettings();
      if (current) paintPrompt();
    },
    begin() {
      active = true;
      seen.clear();
      startAt = null;
      context = '';
      hide();
    },
    end() {
      active = false;
      startAt = null;
      hide();
    },
    get showingTips() { return active && progress.enabled && progress.doneCount < lessons.length; },
    wants(id) { return active && progress.wants(id); },
    observe(id) {
      if (!active || !progress.observe(id)) return;
      if (id === current) hide();
    },
    update({now, solo, camera, inventory, activities, touch: touchInput, quiet}) {
      if (!active || !progress.enabled || progress.doneCount === lessons.length) return;
      if (!quiet || document.hidden) { hide(); return; }
      const stickEnabled = touchInput && root.dataset.touchLook === 'stick';
      if (touch !== touchInput || stick !== stickEnabled) {
        touch = touchInput;
        stick = stickEnabled;
        if (current) paintPrompt();
      }
      startAt ??= now;
      const available = id => progress.wants(id) && (!seen.has(id) || id === current);
      const candidate = guideCandidate({solo, camera, context, inventory, activities, seconds: (now - startAt) / 1000}, available);
      if (current) {
        if (now >= showingUntil || candidate !== current) hide();
        else return;
      }
      if (!candidate || seen.has(candidate)) return;
      seen.add(candidate);
      current = candidate;
      showingUntil = now + cueDuration;
      prompt.dataset.lesson = candidate;
      prompt.hidden = false;
      paintPrompt();
    },
  };
}
