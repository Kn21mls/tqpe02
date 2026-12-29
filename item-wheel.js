import {keyHint, resolve} from './key-bindings.js';
import {schoolItems} from './school-items.js';

const icons = {
  flashlight: 'M5 25l1-4 9-9 1-5 3-3 9 9-3 3-5 1-9 9-4 1-2-2Zm10-13 5 5m-9 2 2 2M23 3l-1 3m6 3 3-1M26 6l3-3',
  plane: 'M3 10 29 3 19 29l-5-11-11-8Zm11 8L29 3M14 18l-3 7-1-10',
  apple: 'M16 10c-5-6-13-2-13 6 0 6 5 13 9 13 2 0 3-1 4-1s2 1 4 1c5 0 8-7 8-11-4 0-6-2-6-5 0-2 1-3 2-4-3-1-5-1-8 1Zm0 0c0-4 0-6 4-7M14 7c-3 0-5-1-6-4 4 0 6 1 6 4Z',
  paper: 'm6 8 6-6 10 3 6 8 1 8-7 7-11 1-8-6-1-9 4-6Zm0 0 8 3 5-4 6 7-4 4 4 5M3 23l9-4 5 6 5 3M14 11l-2 8m7-12 2 11m-2 6 2-6',
  pencil: 'm4 28 2-9L22 3a2 2 0 0 1 3 0l4 4a2 2 0 0 1 0 3L13 26l-9 2Zm2-9 7 7M20 5l7 7M9 22 23 8M4 28l5-1-4-4',
  bottle: 'M13 3h6v5l4 4v2l-1 2 1 2v9c0 2-2 3-3 3h-8c-2 0-3-1-3-3v-9l1-2-1-2v-2l4-4V3Zm0 4h6M9 14h14M9 22h14m-14 3h14',
  tennis: 'M16 2a14 14 0 1 0 0 28 14 14 0 0 0 0-28ZM6 6c8 4 9 11 6 23M26 6c-8 4-9 11-6 23',
  chalk: 'm6 20 15-17 6 5-15 17-6-5Zm0 0-2 5 5 4 3-4M19 5l6 5M1 28l2-1m11 2 3-1',
};

export function wheelSelection(x, y, count = 8) {
  if (Math.hypot(x, y) < 12) return -1;
  return (Math.round(Math.atan2(x, -y) * count / (2 * Math.PI)) + count) % count;
}

// Absolute pointers and taps can use the whole painted sector. The hub is
// a dead zone: sliding back into it cancels instead of equipping by mistake.
// Locked mouse input still uses relative motion in wheel.move().
export function wheelSector(x, y, radius, count = 8) {
  if (!(radius > 0)) return -1;
  const distance = Math.hypot(x, y) / radius;
  if (distance < .47 || distance > 1.05) return -1;
  return wheelSelection(x, y, count);
}

export function createItemWheel(root, onSelect) {
  const panel = root.querySelector('.item-wheel-ring');
  const title = root.querySelector('.item-wheel-name');
  const help = root.querySelector('.item-wheel-help');
  const ids = Object.keys(schoolItems);
  const closeButton = root.querySelector('.item-wheel-close');
  const guide = document.createElement('p');
  guide.className = 'item-wheel-guide';
  const indexLabel = document.createElement('span');
  indexLabel.className = 'item-wheel-index';
  indexLabel.setAttribute('aria-hidden', 'true');
  title.before(indexLabel);
  title.setAttribute('role', 'status');
  guide.id = 'item-wheel-guidance';
  root.setAttribute('aria-describedby', guide.id);
  root.append(guide);
  root.tabIndex = -1;
  let practice;
  function explain(id) {
    const say = (ru, en) => language === 'en' ? en : ru;
    if (!id) return viaTouch ? say('Проведи к предмету или коснись его.', 'Slide to an item or tap it.')
      : (resolve('ArrowLeft') === 'ArrowLeft' && resolve('ArrowRight') === 'ArrowRight'
        ? say('Мышь или ← → · Esc отменить', 'Mouse or ← → · Esc to cancel')
        : say('Мышь для выбора · Esc отменить', 'Move to choose · Esc to cancel'));
    if (practice && id === 'tennis') return say('Отойди на два шага от стены и лови мяч после отскока.', 'Stand two steps from a wall and catch the return.');
    if (practice && id === 'bottle') return say('Целься в ровный пол и отпусти на отметке.', 'Aim for level ground and release in the marked zone.');
    if (id === 'chalk') return viaTouch ? say('Подойди к доске, чтобы рисовать.', 'Get close to a board to draw.')
      : say('ЛКМ — рисовать · Shift + ЛКМ — стереть', 'LMB to draw · Shift + LMB to erase');
    if (id === 'flashlight') return viaTouch ? say('Кнопка «Свет» включает и выключает фонарик.', 'Use the Light button to toggle the flashlight.')
      : say('ЛКМ — включить или выключить · ПКМ убрать', 'LMB to toggle · RMB to put away');
    return viaTouch ? say('Удерживай «Бросок» для замаха.', 'Hold Throw to wind up.')
      : say('Держи ЛКМ для броска · ПКМ отпустить', 'Hold LMB to throw · RMB to drop');
  }
  let choice = -1, x = 0, y = 0, language = 'ru', viaTouch = false, previousFocus, pointer = null;
  const buttons = ids.map((id, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'item-wheel-option';
    button.style.setProperty('--x', (Math.sin(i * Math.PI / 4) * 35).toFixed(3) + '%');
    button.style.setProperty('--y', (-Math.cos(i * Math.PI / 4) * 35).toFixed(3) + '%');
    button.innerHTML = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="' + icons[id] + '"/></svg>';
    button.addEventListener('pointerenter', event => { if (pointer === null && event.pointerType !== 'touch') select(i); });
    button.addEventListener('focus', () => select(i));
    button.addEventListener('click', () => { if (!root.hidden && pointer === null) { select(i); close(true); } });
    panel.append(button);
    return button;
  });

  function select(index) {
    if (choice === index) return;
    if (buttons[choice]) buttons[choice].setAttribute('aria-pressed', 'false');
    choice = index;
    panel.classList.toggle('has-selection', index >= 0);
    if (index >= 0) panel.style.setProperty('--bearing', (index * 360 / ids.length) + 'deg');
    indexLabel.textContent = (index >= 0 ? String(index + 1).padStart(2, '0') : '—') + ' / ' + String(ids.length).padStart(2, '0');
    guide.textContent = explain(ids[index]);
    if (buttons[index]) buttons[index].setAttribute('aria-pressed', 'true');
    title.textContent = schoolItems[ids[index]]?.[language] ?? (language === 'en' ? 'Items' : 'Предметы');
  }
  function close(commit = false) {
    if (root.hidden) return;
    const item = ids[choice];
    pointer = null;
    root.hidden = true;
    if (previousFocus?.isConnected && !previousFocus.hidden) previousFocus.focus({preventScroll:true});
    if (commit && item) onSelect(item);
  }
  function pointAt(event) {
    const rect = panel.getBoundingClientRect();
    const radius = rect.width / 2;
    return wheelSector(event.clientX - rect.left - radius, event.clientY - rect.top - radius, radius, ids.length);
  }
  panel.addEventListener('pointerdown', event => {
    if (pointer !== null || document.pointerLockElement || event.button !== 0) return;
    pointer = event.pointerId;
    event.preventDefault();
    try { panel.setPointerCapture(pointer); } catch {} // window handles release even without capture
    select(pointAt(event));
  });
  panel.addEventListener('pointermove', event => {
    if (document.pointerLockElement || (pointer === null ? event.pointerType === 'touch' : pointer !== event.pointerId)) return;
    select(pointAt(event));
  });
  window.addEventListener('pointerup', event => {
    if (pointer !== event.pointerId) return;
    pointer = null;
    select(pointAt(event));
    if (choice !== -1) close(true);
  });
  function cancelPointer(event) {
    if (pointer !== null && (!event || pointer === event.pointerId)) {
      pointer = null;
      select(-1);
    }
  }
  panel.addEventListener('lostpointercapture', cancelPointer);
  window.addEventListener('pointercancel', cancelPointer);
  window.addEventListener('blur', () => { if (!root.hidden) close(); });
  closeButton.onclick = () => close();
  closeButton.addEventListener('focus', () => select(-1));
  root.addEventListener('keydown', event => {
    if (event.code !== 'Tab') return;
    event.preventDefault();
    const options = [...buttons, closeButton];
    const current = options.indexOf(document.activeElement);
    const next = event.shiftKey ? (current <= 0 ? options.length - 1 : current - 1) : (current + 1) % options.length;
    options[next].focus({preventScroll:true});
  });
  root.addEventListener('pointerdown', event => { if (event.target === root && pointer === null) close(); });
  return {
    get open() { return !root.hidden; },
    show(lang, touch, hasPractice = false, equipped = null) {
      if (!root.hidden) return;
      previousFocus = document.activeElement;
      language = lang;
      practice = hasPractice;
      viaTouch = touch;
      root.classList.toggle('is-touch', touch);
      root.hidden = false;
      root.setAttribute('aria-label', lang === 'en' ? 'Choose an item' : 'Выбор предмета');
      root.querySelector('.item-wheel-close').setAttribute('aria-label', lang === 'en' ? 'Close' : 'Закрыть');
      help.textContent = touch ? (lang === 'en' ? 'Tap an item' : 'Коснись предмета')
        : (lang === 'en' ? 'Release ' + keyHint('Q',lang) + ' to select' : 'Отпусти ' + keyHint('Q',lang) + ' для выбора');
      buttons.forEach((button, i) => {
        button.setAttribute('aria-label', schoolItems[ids[i]][lang]);
        if (ids[i] === equipped) button.setAttribute('aria-current', 'true');
        else button.removeAttribute('aria-current');
        button.setAttribute('aria-pressed', 'false');
      });
      choice = -2;
      x = y = 0;
      select(-1);
      root.focus({preventScroll:true});
    },
    move(dx, dy) {
      x += dx;
      y += dy;
      const distance = Math.hypot(x, y);
      if (distance > 88) { x *= 88 / distance; y *= 88 / distance; }
      select(wheelSelection(x, y));
    },
    key(code) {
      const offsets = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1};
      if (code in offsets) select(choice < 0 ? 0 : (choice + offsets[code] + ids.length) % ids.length);
      if (code === 'Enter' || (code === 'Space' && document.activeElement !== root)) close(true);
      if (code === 'Escape') close();
    },
    close,
  };
}
