import {stationReadout} from './hunt-station.js';

// Reuse the existing native dialog and button slots; capture never pauses the match.
export function bindStationDialog(panel, press, replay) {
  const byId = id => panel.querySelector('#repair-' + id);
  const buttons = [...panel.querySelectorAll('[data-switch]')];
  const repeat = document.createElement('button');
  repeat.type = 'button';
  repeat.id = 'repair-replay';
  repeat.className = 'ghost';
  repeat.onclick = replay;
  byId('close').before(repeat);
  panel.setAttribute('aria-describedby', 'repair-hint repair-code');
  byId('code').setAttribute('aria-live', 'polite');
  buttons.forEach((button, index) => {
    button.onclick = () => press(index + 1);
    button.setAttribute('aria-keyshortcuts', String(index + 1));
  });
  panel.addEventListener('keydown', event => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const button = /^[1-3]$/.test(event.key) ? buttons[Number(event.key) - 1]
      : event.code === 'KeyR' && !repeat.hidden ? repeat : null;
    if (button || event.repeat && ['Space', 'Enter'].includes(event.code)) event.preventDefault();
    if (button && !event.repeat) button.click();
  });
  const css = document.createElement('style');
  css.textContent = `
    #repair-panel{padding:18px;width:min(26rem,94vw);max-height:calc(100dvh - 12px);font:500 16px/1.35 var(--f-text)}
    #repair-panel::backdrop{background:#0a0b0842}
    #repair-panel h2{font:800 21px/1.1 var(--f-sign);text-transform:uppercase;letter-spacing:-.01em}
    #repair-panel p,#repair-panel h2{margin:0 0 9px}
    #repair-hint{min-height:2.7em;color:var(--paper-2)}
    #repair-code{display:block;border-radius:12px;background:#0b0c08;padding:11px;white-space:pre;
      text-align:center;font:600 24px/1.2 system-ui,sans-serif;color:var(--lamp-hot)}
    #repair-progress{font-size:14.5px}
    #repair-panel[data-miss] #repair-progress{color:var(--exit-2)}
    #repair-panel>div,#repair-panel form{display:flex;gap:8px}
    #repair-panel form{margin-top:8px}
    #repair-panel button{flex:1;min-width:0;min-height:46px;cursor:pointer;touch-action:manipulation;
      padding:6px 10px;border:0;border-radius:99em;background:none;color:inherit;box-shadow:inset 0 0 0 1.5px rgba(246,241,226,.42);
      font:600 15px/1.15 var(--f-text);letter-spacing:0;text-transform:none}
    #repair-panel button[hidden]{display:none}
    #repair-panel [data-switch]{border-radius:12px;background:rgba(236,211,154,.14);box-shadow:inset 0 0 0 1px var(--line-2);font:600 19px/1.1 system-ui,sans-serif;gap:6px;flex-wrap:wrap}
    #repair-panel kbd{font:650 14px/1 var(--f-text);background:var(--lamp);color:var(--ink)}
    #repair-panel button:hover{background:rgba(236,211,154,.24)}
    #repair-panel button:focus-visible{outline:2px solid var(--lamp-hot);outline-offset:2px}
    #repair-panel [aria-disabled=true]{opacity:.67;cursor:default}
    @media(max-height:420px){
      #repair-panel{padding:12px;font-size:15px;margin-inline:auto max(10px,env(safe-area-inset-right));width:min(23rem,74vw)}
      #repair-panel h2{font-size:17px}#repair-panel p,#repair-panel h2{margin-bottom:5px}
      #repair-code{padding:6px;font-size:20px}
    }
  `;
  document.head.append(css);

  return function paint(task, state, language, now, replaying, legacy, pending, retry, actor) {
    const view = stationReadout(task, state, language, now, replaying, actor);
    const en = language === 'en';
    const copy = (ru, english) => en ? english : ru;
    if (legacy && task.kind === 'sequence') {
      const shown = stationReadout(task, state, language, now, true);
      view.code = shown.code;
      view.hint = copy('Повтори знаки слева направо.', 'Repeat these symbols from left to right.');
      view.reveal = false;
    }
    byId('title').textContent = view.title;
    byId('hint').textContent = view.hint;
    byId('code').textContent = view.code;
    byId('progress').textContent = retry ? copy('Нет подтверждения. Повтори ход.', 'No confirmation. Try again.')
      : pending ? copy('Проверка…', 'Checking…') : view.status;
    panel.toggleAttribute('data-miss', view.miss || retry);
    repeat.hidden = !view.reveal || pending;
    repeat.textContent = copy('R · Повтор', 'R · Replay');
    byId('close').textContent = legacy ? copy('Выйти и сбросить', 'Leave and reset')
      : copy('Отойти · ход сохранён', 'Leave · progress saved');
    buttons.forEach((button, i) => {
      if (button.dataset.symbol !== view.buttons[i]) {
        const key = document.createElement('kbd');
        key.textContent = String(i + 1);
        button.dataset.symbol = view.buttons[i];
        button.replaceChildren(key, view.buttons[i]);
      }
      button.setAttribute('aria-disabled', String(pending || view.disabled));
    });
    return view.next ?? Infinity;
  };
}
