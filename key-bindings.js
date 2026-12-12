// Remappable keys. The game code keeps reading the default key codes (KeyW, KeyE, ...); the
// handlers pass every physical key through resolve(), which turns a rebound key back into the
// default code of its action. A key that was moved away from an action stops doing it.
export const bindable = [
  {id: 'forward', code: 'KeyW', ru: 'Вперёд', en: 'Forward'},
  {id: 'back', code: 'KeyS', ru: 'Назад', en: 'Back'},
  {id: 'left', code: 'KeyA', ru: 'Влево', en: 'Left'},
  {id: 'right', code: 'KeyD', ru: 'Вправо', en: 'Right'},
  {id: 'jump', code: 'Space', ru: 'Прыжок', en: 'Jump'},
  {id: 'sprint', code: 'ShiftLeft', ru: 'Бег', en: 'Sprint'},
  {id: 'crouch', code: 'KeyC', ru: 'Присесть', en: 'Crouch'},
  {id: 'use', code: 'KeyE', ru: 'Действие', en: 'Use'},
  {id: 'items', code: 'KeyQ', ru: 'Предметы', en: 'Items'},
  {id: 'rotate', code: 'KeyR', ru: 'Повернуть предмет', en: 'Turn held piece'},
  {id: 'shove', code: 'KeyG', ru: 'Толкнуть игрока', en: 'Shove player'},
  {id: 'seek-decoy', code: 'KeyV', ru: 'Ложный стук', en: 'Decoy knock'},
  {id: 'emote', code: 'KeyB', ru: 'Эмоция', en: 'Emote'},
  {id: 'fly', code: 'KeyF', ru: 'Полёт', en: 'Fly'},
  {id: 'ragdoll', code: 'KeyX', ru: 'Упасть / встать', en: 'Fall over / get up'},
];

// The hint text in prompts still says 'E' or 'Q'; these are the actions behind those labels.
const legacyHints = {E: 'use', Q: 'items', R: 'rotate', G: 'shove', V: 'seek-decoy', B: 'emote', F: 'fly'};
const refused = new Set(['Escape', 'Tab', 'Enter', 'Backspace', 'MetaLeft', 'MetaRight', 'ContextMenu']);
const defaults = new Map(bindable.map(item => [item.id, item.code]));
let current = new Map(defaults);
let forward = new Map(), blocked = new Set();

function rebuild() {
  forward = new Map();
  blocked = new Set();
  for (const [id, code] of current) {
    const base = defaults.get(id);
    forward.set(code, base);
    if (code !== base && ![...current.values()].includes(base)) blocked.add(base);
  }
}
rebuild();

export function resolve(code) {
  if (forward.has(code)) return forward.get(code);
  return blocked.has(code) ? null : code;
}

export function isBindableKey(code) {
  return typeof code === 'string' && !refused.has(code) && /^(Key[A-Z]|Digit\d|Space|Shift(Left|Right)|Control(Left|Right)|Alt(Left|Right)|Backquote|Minus|Equal|Bracket(Left|Right)|Semicolon|Quote|Comma|Period|Slash|Backslash|Numpad\d|Arrow(Up|Down|Left|Right)|Tab)$/.test(code) && code !== 'Tab';
}

// Rebinding to a key that another action uses swaps the two.
export function setBinding(id, code) {
  if (!defaults.has(id) || !isBindableKey(code)) return false;
  const previous = current.get(id);
  if (previous === code) return true;
  for (const [other, used] of current) if (used === code) current.set(other, previous);
  current.set(id, code);
  rebuild();
  return true;
}

export function resetBindings() {
  current = new Map(defaults);
  rebuild();
}

export function loadBindings(saved) {
  current = new Map(defaults);
  if (saved && typeof saved === 'object') {
    const wanted = new Map();
    for (const [id, code] of Object.entries(saved)) if (defaults.has(id) && isBindableKey(code)) wanted.set(id, code);
    // Two actions on one key would make a saved file ambiguous: keep the first of each key.
    const taken = new Set();
    for (const [id, code] of wanted) {
      if (taken.has(code)) continue;
      taken.add(code);
      current.set(id, code);
    }
    // Older bindings could reuse G before shove became a dedicated action.
    // Keep that player's choices and choose an unused default for the new action.
    for (const id of ['shove', 'seek-decoy']) {
      if (wanted.has(id) || !taken.has(defaults.get(id))) continue;
      const used = new Set(current.values());
      const alternate = [...'HVUJMNKLPOTYI'].map(letter => 'Key' + letter).find(code => !used.has(code));
      if (alternate) current.set(id, alternate);
    }
    // Any action still on a default key that a saved choice took must move: fall back to defaults.
    const used = new Map();
    for (const [id, code] of current) used.set(code, [...(used.get(code) ?? []), id]);
    for (const ids of used.values()) if (ids.length > 1) { current = new Map(defaults); break; }
  }
  rebuild();
}

// Only the differences from the defaults are stored.
export function exportBindings() {
  const changed = {};
  for (const [id, code] of current) if (code !== defaults.get(id)) changed[id] = code;
  return changed;
}

export function codeFor(id) {
  return current.get(id) ?? defaults.get(id);
}

export function keyLabel(code, language = 'ru') {
  if (code === 'Space') return language === 'en' ? 'Space' : 'Пробел';
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (code.startsWith('Shift')) return 'Shift';
  if (code.startsWith('Control')) return 'Ctrl';
  if (code.startsWith('Alt')) return 'Alt';
  if (code.startsWith('Arrow')) return {ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→'}[code];
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
  return code;
}

export function bindingLabel(id, language = 'ru') {
  return keyLabel(codeFor(id), language);
}

// 'E' in a prompt becomes whatever key the player chose for that action.
export function keyHint(legacy, language = 'ru') {
  const id = legacyHints[legacy];
  return id ? bindingLabel(id, language) : legacy;
}
