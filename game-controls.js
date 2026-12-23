import {bindingLabel} from './key-bindings.js';
// Shared by the map walkthrough and the solo game.
const labels = {
  ru: {
    help: 'Управление', settings: 'Графика', close: 'Закрыть',
    tour: 'Прогулка', solo: 'Свободная игра', loading: 'Загрузка модели',
    reset: '↺ К началу', resetTitle: 'Вернуться в точку входа',
    quality: 'Качество изображения', fov: 'Угол обзора', effects: 'Эффекты VHS',
    'reduced-capture': 'Снизить интенсивность сцен поимки',
    sensitivity: 'Чувствительность мыши', 'touch-sensitivity': 'Чувствительность касаний', sensitivityReset: 'Сбросить чувствительность',
    huntAction: 'активировать ближайший цветной щиток или открыть дверь',
    audio: 'Звуки школы', crouch: 'присесть', emote: 'выполнить выбранную эмоцию',
    counter: 'Показывать FPS', adaptive: 'Адаптивное', potato: 'Potato (без VHS)',
    'potato-output': 'Рендер в Potato', direct: 'Прямой (по умолчанию)', offscreen: 'Через буфер (эксперимент)', low: 'Низкое', medium: 'Среднее', high: 'Высокое',
    forward: 'Вперёд', left: 'Влево', back: 'Назад', right: 'Вправо',
    jump: 'Прыжок', jumpOrUp: 'Прыжок или подъём', fly: 'Полёт', down: 'Вниз',
    walk: 'или стрелки — ходьба', sprint: 'ускориться', space: 'Пробел',
    door: 'открыть или закрыть дверь перед собой', plane: 'бросить бумажный самолётик',
    pickup: 'двери, вход и выход из укрытий', items: 'удерживай, чтобы выбрать предмет',
    throwProp: 'держи и иди назад, чтобы тянуть мебель. Лёгкий предмет — клик для подбора, удержание для броска', drop: 'отпустить предмет',
    flight: 'переключить полёт', up: 'подняться', descend: 'опуститься',
    rotate: 'поворот, с Shift — обратно', holdDistance: 'дальность переноски или поворот тяжёлой мебели', scroll: 'Колесо',
    mouse: 'Двигай мышью для обзора. Когда курсор свободен, зажми левую кнопку и потяни.',
    escape: 'пауза и освобождение курсора',
    touch: 'На телефоне двигайся левым джойстиком, а для обзора проведи по свободной части экрана. Правый джойстик можно включить в настройках.',
    touchSolo: 'Открой «Предметы», выбери вещь и удерживай «Бросок». Кнопка взаимодействия меняется под прицелом.',
    touchTour: 'Кнопка ✈ переключает полёт.',
  },
  en: {
    help: 'Controls', settings: 'Graphics', close: 'Close',
    tour: 'Walkthrough', solo: 'Free play', loading: 'Loading the model',
    reset: '↺ Start point', resetTitle: 'Return to the starting point',
    quality: 'Image quality', fov: 'Field of view', effects: 'VHS effects',
    'reduced-capture': 'Reduce capture scene intensity',
    sensitivity: 'Mouse sensitivity', 'touch-sensitivity': 'Touch sensitivity', sensitivityReset: 'Reset sensitivity',
    huntAction: 'activate a nearby coloured panel or open a door',
    audio: 'School sounds', crouch: 'crouch', emote: 'play the selected emote',
    counter: 'Show FPS', adaptive: 'Adaptive', potato: 'Potato (no VHS)',
    'potato-output': 'Potato rendering', direct: 'Direct (default)', offscreen: 'Offscreen (experimental)', low: 'Low', medium: 'Medium', high: 'High',
    forward: 'Forward', left: 'Left', back: 'Back', right: 'Right',
    jump: 'Jump', jumpOrUp: 'Jump or ascend', fly: 'Fly', down: 'Descend',
    walk: 'or arrow keys to walk', sprint: 'sprint', space: 'Space',
    door: 'open or close the door in front of you', plane: 'throw a paper plane',
    pickup: 'use doors, enter or leave cover', items: 'hold to choose an item',
    throwProp: 'hold and walk backward to pull furniture. Click to pick up light objects, hold to throw', drop: 'drop the held object',
    flight: 'toggle flight', up: 'ascend', descend: 'descend',
    rotate: 'rotate, Shift to reverse', holdDistance: 'adjust reach or pivot heavy furniture', scroll: 'Wheel',
    mouse: 'Move the mouse to look around. When the cursor is free, click and drag.',
    escape: 'pause and release the cursor',
    touch: 'On a touch screen, use the left stick to move and swipe a free part of the screen to look around. A right stick is optional in settings.',
    touchSolo: 'Open Items, choose an object, then hold Throw. The interact button changes with what you aim at.',
    touchTour: 'Tap ✈ to toggle flight.',
  },
};

function strings(language) {
  return language === 'en' ? labels.en : labels.ru;
}

export function panelTitle(language, help) {
  const text = strings(language);
  return help ? text.help : text.settings;
}

function shortcut(key, description) {
  const row = document.createElement('p');
  const symbol = document.createElement('kbd');
  symbol.textContent = key;
  row.append(symbol, ' ' + description);
  return row;
}

function paragraph(value) {
  const row = document.createElement('p');
  row.textContent = value;
  return row;
}

export function localizeControls(language, solo, multiplayer, hunt) {
  const text = strings(language);
  const byId = id => document.getElementById(id);
  byId('help').textContent = text.help;
  byId('settings').textContent = text.settings;
  byId('close').setAttribute('aria-label', text.close);
  byId('load-meter').setAttribute('aria-label', text.loading);
  byId('tour').setAttribute('aria-label', solo ? text.solo : text.tour);
  byId('reset').textContent = text.reset;
  byId('reset').title = text.resetTitle;

  for (const id of ['quality', 'fov', 'sensitivity', 'touch-sensitivity', 'effects', 'counter', 'school-audio', 'reduced-capture']) {
    const label = byId(id)?.closest('label');
    if (!label) continue;
    label.firstChild.textContent = text[id === 'school-audio' ? 'audio' : id] + ' ';
  }
  byId('sensitivity-reset').textContent = text.sensitivityReset;
  for (const option of byId('quality').options) option.textContent = text[option.value];
  const potatoOutput = byId('potato-output');
  if (potatoOutput) {
    potatoOutput.closest('label').firstChild.textContent = text['potato-output'] + ' ';
    for (const option of potatoOutput.options) option.textContent = text[option.value];
  }
  const padLabels = {
    KeyW: text.forward, KeyA: text.left, KeyS: text.back, KeyD: text.right,
    Space: solo ? text.jump : text.jumpOrUp, KeyC: text.down,
  };
  for (const key of byId('pad').querySelectorAll('[data-key]')) {
    key.setAttribute('aria-label', padLabels[key.dataset.key]);
  }
  byId('padFly').textContent = text.fly;
  byId('padDown').textContent = text.down;
  byId('pad').querySelector('[data-key="Space"]').textContent = text.jump;
  const label = id => bindingLabel(id, language);
  const special = multiplayer ? [] : hunt ? [shortcut(label('crouch') + ' / Ctrl', text.crouch)] : solo ? [
    shortcut(label('items'), text.items), shortcut(language === 'en' ? 'LMB' : 'ЛКМ', text.throwProp),
    shortcut(language === 'en' ? 'RMB' : 'ПКМ', text.drop), shortcut(label('rotate'), text.rotate),
    shortcut(text.scroll, text.holdDistance), shortcut(label('crouch') + ' / Ctrl', text.crouch), shortcut(label('emote'), text.emote),
  ] : [
    shortcut(label('fly'), text.flight), shortcut(label('jump') + ' / ' + label('crouch'), text.up + ' / ' + text.descend),
  ];
  const touchHelp = paragraph(multiplayer || hunt ? text.touch : text.touch + ' ' + (solo ? text.touchSolo : text.touchTour));
  touchHelp.className = 'touch-help';
  byId('instructions').replaceChildren(
    shortcut(['forward', 'left', 'back', 'right'].map(label).join(' '), text.walk), shortcut(label('sprint'), text.sprint), shortcut(label('jump'), text.jump),
    ...(multiplayer ? [] : [shortcut(label('use'), solo && !hunt ? text.pickup : hunt ? text.huntAction : text.door)]), ...special, paragraph(text.mouse), shortcut('Esc', text.escape),
    touchHelp,
  );
}
