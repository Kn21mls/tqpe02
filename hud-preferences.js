// Local presentation choices only; the match/HUD data and control bindings are unchanged.
const choices = {
  'hud-mode': {
    title: ['Детализация HUD', 'HUD detail'],
    options: {standard: ['Обычная', 'Standard'], minimal: ['Минимальная', 'Minimal']},
    fallback: 'standard',
  },
  'hud-size': {
    title: ['Размер текста HUD', 'HUD text size'],
    options: {compact: ['Компактный', 'Compact'], standard: ['Стандартный', 'Standard'], large: ['Крупный', 'Large']},
    fallback: 'standard',
  },
  'hud-opacity': {
    title: ['Непрозрачность подложек HUD', 'HUD panel opacity'],
    options: {light: ['75%', '75%'], standard: ['90%', '90%'], solid: ['100%', '100%']},
    fallback: 'standard',
  },
  'touch-look': {
    title: ['Обзор на сенсорном экране', 'Touch camera control'],
    options: {swipe: ['Смахивание', 'Swipe'], stick: ['Смахивание и джойстик', 'Swipe and stick']},
    fallback: 'swipe',
  },
};
const scales = {compact: .9, standard: 1, large: 1.15};
const opacities = {light: .75, standard: .9, solid: 1};
const reducedMotionKey = 'hud-reduced-motion';

export function readHudPreferences(settings) {
  return {
    ...Object.fromEntries(Object.entries(choices).map(([key, {options, fallback}]) => [key,
      typeof settings?.[key] === 'string' && Object.hasOwn(options, settings[key]) ? settings[key] : fallback])),
    [reducedMotionKey]: settings?.[reducedMotionKey] === true,
  };
}

export function applyHudPreferences(tour, preferences) {
  const prefs = readHudPreferences(preferences);
  tour.dataset.gameHud = prefs['hud-mode'];
  tour.dataset.touchLook = prefs['touch-look'];
  tour.style.setProperty('--game-hud-scale', scales[prefs['hud-size']]);
  tour.style.setProperty('--game-hud-opacity', opacities[prefs['hud-opacity']]);
  tour.ownerDocument.documentElement.classList.toggle('game-reduced-motion', prefs[reducedMotionKey]);
}

export function mountHudPreferences(container, tour, preferences, save) {
  const doc = container.ownerDocument;
  const element = (tag, data) => Object.assign(doc.createElement(tag), data);
  const group = element('fieldset', {id: 'game-hud-settings'});
  const heading = element('legend');
  const note = element('p', {id: 'game-hud-settings-note', className: 'setting-note'});
  group.append(heading);
  const translations = [
    [heading, ['Игровой интерфейс', 'In-game interface']],
    [note, [
      'Минимальный HUD скрывает декоративные данные. Цели, предупреждения и подсказки остаются.',
      'Minimal HUD hides decorative readouts. Objectives, warnings and action cues stay visible.',
    ]],
  ];
  function addControl(key, title, control, className) {
    const row = element('label', {className});
    const caption = element('span');
    control.id = key;
    row.append(caption, control);
    group.append(row);
    translations.push([caption, title]);
    control.addEventListener('input', () => {
      preferences[key] = control.type === 'checkbox' ? control.checked : control.value;
      applyHudPreferences(tour, preferences);
      save();
    });
  }
  const atmosphere = {
    title: ['Свободная игра: необычные события', 'Free play: unusual events'],
    options: {
      off: ['Выкл.', 'Off'],
      quiet: ['Только тихие звуки', 'Soft audio only'],
      standard: ['Обычные', 'Standard'],
    },
  };
  const value = preferences['free-atmosphere'];
  if (typeof value !== 'string' || !Object.hasOwn(atmosphere.options, value)) preferences['free-atmosphere'] = 'standard';
  for (const [key, {title, options}] of Object.entries({...choices, 'free-atmosphere': atmosphere})) {
    const input = element('select');
    for (const [value, labels] of Object.entries(options)) {
      const option = element('option', {value});
      translations.push([option, labels]);
      input.append(option);
    }
    input.value = preferences[key];
    if (key === 'hud-mode') input.setAttribute('aria-describedby', note.id);
    addControl(key, title, input, 'setting-select');
  }
  addControl(reducedMotionKey, ['Уменьшить движения в игре', 'Reduce motion in game'],
    element('input', {type: 'checkbox', checked: preferences[reducedMotionKey]}), 'check');
  group.append(note);
  const bindings = container.querySelector('#bindings')?.closest('fieldset');
  if (bindings) bindings.before(group);
  else container.append(group);
  applyHudPreferences(tour, preferences);
  return language => {
    const index = language === 'en' ? 1 : 0;
    for (const [node, words] of translations) node.textContent = words[index];
  };
}
