import { animate, createScope, createTimeline, engine } from 'animejs';
// Godot owns mode, focus and all input after the first frame of its real menu.
const byId = id => document.getElementById(id);
const canvas = byId('canvas'), foyer = byId('status'), message = byId('message');
const progress = byId('progress'), percent = byId('percent'), retry = byId('retry');
const english = localStorageLanguage() === 'en';
function localStorageLanguage() {
  try { return localStorage.getItem('nis-language') || 'ru'; } catch { return 'ru'; }
}
const say = (ru,en) => english ? en : ru;
if (english) {
  document.documentElement.lang = 'en';
  byId('legacy-entry').textContent = 'Multiplayer in the previous version';
  byId('collection').textContent = 'School video archive';
  byId('edition').textContent = 'After the last bell';
  byId('caption').textContent = 'Corridor outside Room 305';
  retry.textContent = 'Retry';
  progress.setAttribute('aria-label','Loading');
}
message.textContent = say('Чтение архива…','Reading the archive…');
engine.pauseOnDocumentHidden = true;
const scope = createScope({ root: foyer, mediaQueries: { quiet: '(prefers-reduced-motion: reduce)' } });
scope.add(({matches}) => {
  if (matches.quiet) return;
  createTimeline({defaults:{ease:'outCubic'}})
    .add('figure img',{opacity:[0.58,1],duration:235},0);
});
let closed = false, watchdog;
// Mirror the language only, so refresh and errors match the user's last choice.
const locale = new MutationObserver(() => {
  const lang = canvas.dataset.nisLang;
  if (lang !== 'ru' && lang !== 'en') return;
  document.documentElement.lang = lang;
  try { localStorage.setItem('nis-language',lang); } catch { /* private browsing */ }
});
locale.observe(canvas,{attributes:true,attributeFilter:['data-nis-lang']});
const ready = new MutationObserver(transfer);
ready.observe(canvas,{attributes:true,attributeFilter:['data-nis-page']});
function stop() {
  ready.disconnect();
  clearTimeout(watchdog);
  scope.revert();
}
function transfer() {
  if (closed || !canvas.dataset.nisPage) return;
  closed = true;
  stop();
  foyer.inert = true;
  foyer.style.pointerEvents = 'none';
  canvas.focus({preventScroll:true});
  const remove = () => foyer.remove();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || canvas.dataset.nisReduced === 'true' || document.hidden) remove();
  else animate(foyer,{opacity:0,duration:155,ease:'outQuad',onComplete:remove});
}
function failure(reason) {
  if (closed) return;
  stop();
  message.textContent = reason;
  progress.hidden = percent.hidden = true;
  retry.hidden = false;
  retry.onclick = () => { retry.disabled = true; location.reload(); };
  // A stalled request may still finish. Keep the hand-off armed.
  ready.observe(canvas,{attributes:true,attributeFilter:['data-nis-page']});
}
function deadline() {
  clearTimeout(watchdog);
  watchdog = setTimeout(() => failure(say('Загрузка затянулась. Проверьте соединение.','Loading is taking longer than usual. Check your connection.')),60000);
}
function onProgress(current,total) {
  if (closed || !total || !current) return;
  deadline();
  const n = Math.min(100,Math.floor(current * 100 / total));
  progress.setAttribute('aria-valuenow',n);
  byId('bar').style.transform = 'scaleX(' + (n/100) + ')';
  percent.textContent = n+'%';
  if (n===100) message.textContent = say('Открываем архив…','Opening the archive…');
}
try {
  const missing = Engine.getMissingFeatures({threads:false});
  if (missing.length) failure(say('Браузер не поддерживает ','This browser needs ') + missing.join(', '));
  else {
    deadline();
    new Engine(NIS_GODOT_CONFIG).startGame({onProgress}).then(transfer,() =>
      failure(say('Не удалось загрузить игру. Проверьте соединение.','Could not load the game. Check your connection.')));
  }
} catch {
  failure(say('Не удалось запустить игру. Проверьте WebGL 2.','Could not start the game. Check WebGL 2.'));
}
