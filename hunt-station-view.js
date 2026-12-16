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
    #repair-panel{padding:14px;width:min(25rem,94vw);max-height:calc(100dvh - 12px);background:#122025;
      border:1px solid #798887;box-shadow:0 6px 24px #0006;color:#f5f2e4;font:15px/1.3 var(--f-mono)}
    #repair-panel::backdrop{background:#07121c42}
    #repair-panel h2{font:700 19px/1.2 var(--f-mono);text-transform:uppercase;letter-spacing:.08em}
    #repair-panel p,#repair-panel h2{margin:0 0 7px}
    #repair-hint{min-height:2.6em}
    #repair-code{display:block;background:#071317;padding:8px;white-space:pre;
      text-align:center;font:600 23px/1.2 system-ui,sans-serif;color:#f2dc99}
    #repair-progress{font-size:13px}
    #repair-panel[data-miss] #repair-progress{color:#ffb082}
    #repair-panel>div,#repair-panel form{display:flex;gap:6px}
    #repair-panel form{margin-top:6px}
    #repair-panel button{flex:1;min-width:0;min-height:44px;cursor:pointer;touch-action:manipulation;
      padding:5px;border:1px solid #7b8a88;background:#1b3036;color:inherit;box-shadow:none;
      font:600 13px/1.1 var(--f-mono);letter-spacing:0;text-transform:none}
    #repair-panel button[hidden]{display:none}
    #repair-panel [data-switch]{font:600 18px/1.1 system-ui,sans-serif;gap:6px;flex-wrap:wrap}
    #repair-panel kbd{font:700 14px/1 var(--f-mono);background:#f2dc99;color:#15252b}
    #repair-panel button:hover,#repair-panel button:focus-visible{background:#30464b;outline:1px solid #f2dc99}
    #repair-panel [aria-disabled=true]{opacity:.67;cursor:default}
    @media(max-height:420px){
      #repair-panel{padding:9px;font-size:14px;margin-inline:auto max(10px,env(safe-area-inset-right));width:min(23rem,74vw)}
      #repair-panel h2{font-size:16px}#repair-panel p,#repair-panel h2{margin-bottom:4px}
      #repair-code{padding:4px;font-size:20px}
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
