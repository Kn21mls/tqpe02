import { animate, createAnimatable, createScope, createTimeline, engine } from 'animejs';
import { startupFailureCopy } from './startup-feedback.js';

// Godot owns mode, input and focus as soon as its first frame is ready.
const byId = id => document.getElementById(id);
const canvas = byId('canvas'), foyer = byId('status'), message = byId('message');
const progress = byId('progress'), percent = byId('percent'), retry = byId('retry');
const bar = byId('bar');
const MOTION = Object.freeze({
  reveal: 180, progress: 125, handoff: 150, ease: 'outQuad',
});
const quiet = matchMedia('(prefers-reduced-motion: reduce)');
const skipMotion = () => quiet.matches || canvas.dataset.nisReduced === 'true' || document.hidden;
const english = localStorageLanguage() === 'en';
function localStorageLanguage() {
  try { return localStorage.getItem('nis-language') || 'ru'; } catch { return 'ru'; }
}
const say = (ru,en) => english ? en : ru;
const loading = say('Загрузка игры…','Loading game…');
const starting = say('Запуск игры…','Starting game…');
if (english) {
  document.documentElement.lang = 'en';
  byId('legacy-entry').textContent = 'Multiplayer in the previous version';
  retry.textContent = 'Retry';
  progress.setAttribute('aria-label','Loading');
}
message.textContent = loading;
canvas.inert = true;
engine.pauseOnDocumentHidden = true;
let revealed = false;
const scope = createScope({root:foyer,mediaQueries:{quiet:'(prefers-reduced-motion: reduce)'}});
scope.add(({matches}) => {
  if (revealed || matches.quiet || skipMotion()) return;
  revealed = true;
  createTimeline({defaults:{ease:MOTION.ease}})
    .add('figure img',{opacity:[0.89,1],duration:MOTION.reveal},0);
});
let closed = false, failureState = null, watchdog, lastProgress = -1, progressMotion, handoff;
const motionListeners = new AbortController();

// Mirror the language only, so refresh and errors match the user's last choice.
const locale = new MutationObserver(() => {
  const lang = canvas.dataset.nisLang;
  if (lang !== 'ru' && lang !== 'en') return;
  document.documentElement.lang = lang;
  try { localStorage.setItem('nis-language',lang); } catch { /* private browsing */ }
});
locale.observe(canvas,{attributes:true,attributeFilter:['data-nis-lang']});
const ready = new MutationObserver(transfer);
ready.observe(canvas,{attributes:true,attributeFilter:['data-nis-page','data-nis-reduced']});

function settleBar() {
  progressMotion?.revert();
  progressMotion = null;
  bar.style.transform = 'scaleX(' + (Math.max(0,lastProgress)/100) + ')';
}
function remove() {
  handoff?.cancel();
  handoff = null;
  motionListeners.abort();
  foyer.remove();
}
function motionChange() {
  if (!skipMotion()) return;
  if (closed) remove();
  else settleBar();
}
quiet.addEventListener('change',motionChange,{signal:motionListeners.signal});
document.addEventListener('visibilitychange',motionChange,{signal:motionListeners.signal});

function transfer() {
  if (closed || !canvas.dataset.nisPage) return;
  closed = true;
  ready.disconnect();
  clearTimeout(watchdog);
  scope.revert();
  settleBar();
  // Fade a visual ghost only; neither mouse nor keyboard waits for it.
  foyer.inert = true;
  foyer.style.pointerEvents = 'none';
  foyer.setAttribute('aria-hidden','true');
  canvas.inert = false;
  canvas.focus({preventScroll:true});
  if (skipMotion()) remove();
  else handoff = animate(foyer,{opacity:0,duration:MOTION.handoff,ease:MOTION.ease,onComplete:remove});
}
// A watchdog is a warning: progress can resume. Rejection from the
// engine is terminal, even if another boot file keeps downloading.
function failure(reason, terminal = true) {
  if (closed || failureState === 'terminal') return;
  clearTimeout(watchdog);
  scope.revert();
  settleBar();
  failureState = terminal ? 'terminal' : 'waiting';
  message.textContent = reason;
  progress.hidden = percent.hidden = true;
  retry.hidden = false;
  retry.onclick = () => { retry.disabled = true; location.reload(); };
  // A stalled request may still finish. Leave the ready observer armed.
}
function deadline() {
  clearTimeout(watchdog);
  watchdog = setTimeout(() => failure(say('Загрузка затянулась. Проверьте соединение.','Loading is taking longer than usual. Check your connection.'),false),60000);
}
function onProgress(current,total) {
  if (closed || failureState === 'terminal' || !total || !current) return;
  deadline();
  const n = Math.min(100,Math.floor(current * 100 / total));
  if (failureState === 'waiting') {
    failureState = null;
    progress.hidden = percent.hidden = false;
    retry.hidden = true;
  } else if (lastProgress === n) return;
  lastProgress = n;
  progress.setAttribute('aria-valuenow',n);
  percent.textContent = n+'%';
  message.textContent = n === 100 ? starting : loading;
  if (skipMotion()) settleBar();
  else {
    progressMotion ??= createAnimatable(bar,{scaleX:{duration:MOTION.progress,ease:MOTION.ease}});
    progressMotion.scaleX(n/100);
  }
}
try {
  const missing = Engine.getMissingFeatures({threads:false});
  if (missing.length) failure(say('Браузер не поддерживает ','This browser needs ') + missing.join(', '));
  else {
    deadline();
    new Engine(NIS_GODOT_CONFIG).startGame({onProgress}).then(transfer,error =>
      failure(startupFailureCopy(error,english)));
  }
} catch (error) {
  failure(startupFailureCopy(error,english));
}
