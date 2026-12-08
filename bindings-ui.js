import {bindable, bindingLabel, exportBindings, isBindableKey, resetBindings, setBinding} from './key-bindings.js';

const copy = {
  ru: {title: 'Клавиши', hint: 'Нажми на клавишу и выбери новую. Esc отменяет.', waiting: 'нажми клавишу', reset: 'Сбросить клавиши'},
  en: {title: 'Keys', hint: 'Select a key and press the new one. Esc cancels.', waiting: 'press a key', reset: 'Reset keys'},
};

// Draws the rebinding list. Rebinding takes the next key press for itself (capture phase), so
// the game never sees it. `onChange` receives only the keys that differ from the defaults.
export function mountBindings(root, {language = 'ru', onChange}) {
  const text = language === 'en' ? copy.en : copy.ru;
  let waiting = null;
  function stop() {
    window.removeEventListener('keydown', capture, true);
    waiting = null;
  }
  function capture(event) {
    event.preventDefault();
    event.stopPropagation();
    if (event.code === 'Escape') { stop(); render(); return; }
    if (!isBindableKey(event.code)) return;
    setBinding(waiting, event.code);
    stop();
    onChange?.(exportBindings());
    render();
  }
  function render() {
    root.replaceChildren();
    const title = document.createElement('p');
    title.className = 'bindings-title';
    title.textContent = text.title;
    const hint = document.createElement('p');
    hint.className = 'bindings-hint';
    hint.textContent = text.hint;
    const list = document.createElement('div');
    list.className = 'binding-list';
    for (const action of bindable) {
      const row = document.createElement('div');
      row.className = 'binding-row';
      const name = document.createElement('span');
      name.textContent = action[language === 'en' ? 'en' : 'ru'];
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'binding-key';
      button.dataset.action = action.id;
      button.textContent = waiting === action.id ? text.waiting : bindingLabel(action.id, language);
      button.setAttribute('aria-pressed', String(waiting === action.id));
      button.onclick = () => {
        if (waiting) stop();
        waiting = action.id;
        window.addEventListener('keydown', capture, true);
        render();
        root.querySelector(`[data-action="${action.id}"]`)?.focus();
      };
      row.append(name, button);
      list.append(row);
    }
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'ghost binding-reset';
    reset.textContent = text.reset;
    reset.onclick = () => {
      stop();
      resetBindings();
      onChange?.(exportBindings());
      render();
    };
    root.append(title, hint, list, reset);
  }
  render();
  return {render, stop};
}
