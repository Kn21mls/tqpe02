import {unlockSteps,toggleSteps,stepSoundEnabled} from './footsteps.js';
import {prefillPlace,syncPresence} from './portal.js';

const $ = id => document.getElementById(id);
const prefs = {quality: 'medium', fov: 72, counter: false, effects: true};
try { Object.assign(prefs, JSON.parse(localStorage.tapeSettings || '{}')); } catch {}

let tour, entryButton;
let session = 0;

function applySettings() {
  document.documentElement.classList.toggle('effects-off', !prefs.effects);
  $('angle').value = prefs.fov + '°';
  $('fps').hidden = !prefs.counter;
  tour?.configure(prefs);
}
for (const id of ['quality', 'fov', 'counter', 'effects']) {
  const input = $(id);
  if (input.type === 'checkbox') input.checked = prefs[id];
  else input.value = prefs[id];
  input.oninput = () => {
    prefs[id] = input.type === 'checkbox' ? input.checked : input.value;
    applySettings();
    try { localStorage.tapeSettings = JSON.stringify(prefs); } catch {}
  };
}
applySettings();

if ('IntersectionObserver' in window) {
  const reveal = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('in-view');
      reveal.unobserve(entry.target);
    }
  }, {threshold: 0.08});
  document.querySelectorAll('.card, .block-head, .contacts > div, .contact-links li')
    .forEach(element => reveal.observe(element));
}

const entryCards = [...document.querySelectorAll('.card[data-place]')];
function openPanel(help) {
  tour?.pause();
  $('panelTitle').textContent = help ? 'Управление' : 'Графика';
  $('options').hidden = help;
  $('instructions').hidden = !help;
  $('panel').showModal();
}
$('settings').onclick = () => openPanel(false);
$('help').onclick = () => openPanel(true);
$('close').onclick = () => $('panel').close();

function showSound() {
  const on = stepSoundEnabled();
  $('sound').setAttribute('aria-pressed', String(on));
  $('sound').textContent = on ? 'Шаги: вкл' : 'Шаги: выкл';
}
showSound();
$('sound').onclick = () => { toggleSteps(); showSound(); };
async function openTour(button) {
  unlockSteps();
  const current = ++session;
  entryButton = button;
  const name = button.dataset.place;
  const resume = $('resume');
  const card = entryCards.find(entry => entry.dataset.place === name);
  $('tape-still').src = card.querySelector('img').src;
  $('tour').classList.remove('live-view');
  $('load-meter').removeAttribute('value');
  $('place-name').textContent = name;
  $('home').hidden = true;
  $('tour').hidden = false;
  $('snap').disabled = $('reset').disabled = true;
  resume.disabled = true;
  resume.hidden = false;
  resume.textContent = 'Загрузка прогулки…';
  $('leave').focus();
  try {
    tour = await import('./tour.js');
    if (current !== session) return;
    tour.configure(prefs);
    resume.textContent = 'Загрузка модели…';
    await tour.prepare();
    if (current !== session) return;
    tour.enter(name, syncPresence);
    $('tour').classList.add('live-view');
    $('snap').disabled = $('reset').disabled = false;
    resume.disabled = false;
    resume.hidden = true;
    resume.onclick = tour.resume;
    if ($('panel').open) tour.pause();
  } catch (error) {
    if (current !== session) return;
    console.error(error);
    resume.textContent = 'Не удалось открыть 3D · Повторить';
    resume.disabled = false;
    resume.onclick = () => openTour(button);
  }
}
function leaveTour() {
  ++session;
  tour?.leave();
  $('tour').hidden = true;
  $('home').hidden = false;
  entryButton.focus();
}
for (const button of document.querySelectorAll('[data-place]')) {
  button.onclick = () => openTour(button);
}
$('leave').onclick = leaveTour;
document.querySelector('.brand').addEventListener('click', () => {
  if (!$('tour').hidden) leaveTour();
});
$('snap').onclick = () => {
  const y = tour.elevation();
  leaveTour();
  prefillPlace(entryButton.dataset.place, y);
};
