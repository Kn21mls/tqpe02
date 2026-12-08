// Shared by the map walkthrough and the solo game.
const labels = {
  ru: {
    help: 'Управление', settings: 'Графика', close: 'Закрыть',
    tour: 'Прогулка', solo: 'Свободная игра', loading: 'Загрузка модели',
    reset: '↺ К началу', resetTitle: 'Вернуться в точку входа',
    quality: 'Качество изображения', fov: 'Угол обзора', effects: 'Эффекты VHS',
    huntAction: 'активировать ближайший цветной щиток или открыть дверь',
    audio: 'Звуки школы', crouch: 'присесть', emote: 'выполнить выбранную эмоцию',
    counter: 'Показывать FPS', low: 'Низкое', medium: 'Среднее', high: 'Высокое',
    forward: 'Вперёд', left: 'Влево', back: 'Назад', right: 'Вправо',
    jump: 'Прыжок', jumpOrUp: 'Прыжок или подъём', fly: 'Полёт', down: 'Вниз',
    walk: 'или стрелки — ходьба', sprint: 'ускориться', space: 'Пробел',
    door: 'открыть или закрыть дверь перед собой', plane: 'бросить бумажный самолётик',
    pickup: 'поднять, толкнуть или отпустить предмет', grab: 'притянуть предмет с 4 м',
    throwProp: 'удерживай, чтобы зарядить бросок', draw: 'рисовать мелом на доске',
    hide: 'спрятаться в шкафчик и выйти',
    flight: 'переключить полёт', up: 'подняться', descend: 'опуститься',
    mouse: 'Двигай мышью для обзора. Когда курсор свободен, зажми левую кнопку и потяни.',
    escape: 'пауза и освобождение курсора',
    touch: 'На телефоне двигайся левым джойстиком, а справа проводи пальцем для обзора.',
    touchSolo: 'У двери нажми кнопку двери. Для броска нажми кнопку самолётика. Для бега отведи джойстик до края.',
    touchTour: 'Кнопка ✈ переключает полёт.',
  },
  en: {
    help: 'Controls', settings: 'Graphics', close: 'Close',
    tour: 'Walkthrough', solo: 'Free play', loading: 'Loading the model',
    reset: '↺ Start point', resetTitle: 'Return to the starting point',
    quality: 'Image quality', fov: 'Field of view', effects: 'VHS effects',
    huntAction: 'activate a nearby coloured panel or open a door',
    audio: 'School sounds', crouch: 'crouch', emote: 'play the selected emote',
    counter: 'Show FPS', low: 'Low', medium: 'Medium', high: 'High',
    forward: 'Forward', left: 'Left', back: 'Back', right: 'Right',
    jump: 'Jump', jumpOrUp: 'Jump or ascend', fly: 'Fly', down: 'Descend',
    walk: 'or arrow keys to walk', sprint: 'sprint', space: 'Space',
    door: 'open or close the door in front of you', plane: 'throw a paper plane',
    pickup: 'pick up, push or drop a prop', grab: 'pull a prop from 4 m',
    throwProp: 'hold to charge a throw', draw: 'draw chalk on the board',
    hide: 'hide in a locker and step out',
    flight: 'toggle flight', up: 'ascend', descend: 'descend',
    mouse: 'Move the mouse to look around. When the cursor is free, click and drag.',
    escape: 'pause and release the cursor',
    touch: 'On a touch screen, use the left joystick to move and swipe on the right to look around.',
    touchSolo: 'Tap the door button to use a nearby door. Tap the plane button to throw. Push the joystick to its edge to run.',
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

  for (const id of ['quality', 'fov', 'effects', 'counter', 'school-audio']) {
    const label = byId(id).closest('label');
    label.firstChild.textContent = text[id === 'school-audio' ? 'audio' : id] + ' ';
  }
  for (const option of byId('quality').options) option.textContent = text[option.value];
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
  const special = multiplayer ? [] : hunt ? [shortcut('Ctrl / C', text.crouch)] : solo ? [
    shortcut('G', text.plane), shortcut('Ctrl / C', text.crouch), shortcut('B', text.emote),
    shortcut('E', text.pickup), shortcut('R', text.grab), shortcut('T', text.throwProp),
    shortcut('V', text.draw), shortcut('E', text.hide),
  ] : [
    shortcut('F', text.flight), shortcut(text.space + ' / C', text.up + ' / ' + text.descend),
  ];
  byId('instructions').replaceChildren(
    shortcut('W A S D', text.walk), shortcut('Shift', text.sprint), shortcut(text.space, text.jump),
    ...(multiplayer ? [] : [shortcut('E', hunt ? text.huntAction : text.door)]), ...special, paragraph(text.mouse), shortcut('Esc', text.escape),
    paragraph(multiplayer || hunt ? text.touch : text.touch + ' ' + (solo ? text.touchSolo : text.touchTour)),
  );
}
