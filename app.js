import {currentPlayerName, openReports, prefillPlace} from './portal.js';
import {loadSchoolMap} from './school-map.js';
import {gameCopy} from './game-copy.js';
import {localizeControls, panelTitle} from './game-controls.js';

const $ = id => document.getElementById(id);
const prefs = {quality: 'medium', fov: 72, counter: false, effects: true};
try { Object.assign(prefs, JSON.parse(localStorage.tapeSettings || '{}')); } catch {}

let tour, entryButton, entryPlace;
let session = 0;
let gameLanguage = 'ru';
try { if (localStorage.getItem('nisLanguage') === 'en') gameLanguage = 'en'; } catch {}
let area = 'play';
let soloActive = false;

function updateGameProfile() {
  const copy = gameCopy[gameLanguage];
  const name = currentPlayerName();
  $('game-profile').textContent = name ? copy.player + ' · ' + name : copy.guest;
}
window.addEventListener('nis-profile-change', updateGameProfile);

function applyLanguage() {
  const gameArea = area !== 'reports';
  const language = gameArea ? gameLanguage : 'ru';
  const copy = gameCopy[language];
  document.documentElement.lang = language;
  document.title = 'NIS Files — ' + (gameArea ? copy.title : 'Неточности карты');
  $('nav-play').textContent = copy.play;
  $('nav-reports').textContent = copy.reports;
  $('open-reports').textContent = copy.profileLink;
  $('mode-title').textContent = copy.title;
  $('solo-intro').textContent = copy.intro;
  $('start-solo').textContent = copy.start;
  $('game-language').value = gameLanguage;
  $('throw-plane').textContent = copy.plane;
  $('use-door').textContent = copy.door;
  $('leave').textContent = gameArea ? copy.leave : '‹ к обзору';
  $('tour').setAttribute('aria-label', gameArea ? copy.title : 'Прогулка');
  localizeControls(language, gameArea);
  updateGameProfile();
}
$('game-language').onchange = () => {
  gameLanguage = $('game-language').value;
  try { localStorage.setItem('nisLanguage', gameLanguage); } catch {}
  applyLanguage();
};

function showSoloStatus({bots, throws, inFlight, lastDistance, bestDistance}) {
  const c = gameCopy[gameLanguage];
  const parts = [c.bots + ': ' + bots, c.throws + ': ' + throws];
  if (inFlight) parts.push(c.flying);
  for (const [label, distance] of [[c.last, lastDistance], [c.best, bestDistance]]) {
    if (distance != null) parts.push(label + ': ' + distance.toLocaleString(gameLanguage, {maximumFractionDigits: 1}) + ' ' + c.unit);
  }
  $('solo-status').textContent = parts.join(' · ');
}

function applySettings() {
  document.documentElement.classList.toggle('effects-off', !prefs.effects);
  $('angle').value = prefs.fov + '°';
  $('fps').hidden = !prefs.counter;
  tour?.configure({...prefs, language: area === 'reports' ? 'ru' : gameLanguage});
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

const entryCards = [...document.querySelectorAll('.card[data-spawn]')];
function openPanel(help) {
  tour?.pause();
  $('panelTitle').textContent = panelTitle(area === 'reports' ? 'ru' : gameLanguage, help);
  $('options').hidden = help;
  $('instructions').hidden = !help;
  $('panel').showModal();
}
$('settings').onclick = () => openPanel(false);
$('help').onclick = () => openPanel(true);
$('close').onclick = () => $('panel').close();

async function openTour(button, solo = false) {
  soloActive = solo;
  const copy = gameCopy[gameLanguage];
  const options = solo ? {mode: 'solo', language: gameLanguage, onStatus: showSoloStatus} : undefined;
  const current = ++session;
  entryButton = button;
  const spawnId = solo ? undefined : button.dataset.spawn;
  const resume = $('resume');
  const card = solo ? entryCards[0] : entryCards.find(entry => entry.dataset.spawn === spawnId);
  $('tape-still').src = card.querySelector('img').src;
  $('tour').classList.remove('live-view');
  $('load-meter').removeAttribute('value');
  $('place-name').textContent = solo ? copy.title : card.querySelector('strong').textContent;
  $('game-lobby').hidden = true;
  $('snap').hidden = solo;
  for (const id of ['throw-plane', 'use-door', 'solo-status']) $(id).hidden = true;
  $('home').hidden = true;
  $('tour').hidden = false;
  $('snap').disabled = $('reset').disabled = true;
  resume.disabled = true;
  resume.hidden = false;
  resume.textContent = solo ? copy.loading : 'Загрузка прогулки…';
  $('leave').focus();
  try {
    tour = await import('./tour.js');
    if (current !== session) return;
    tour.configure({...prefs, language: solo ? gameLanguage : 'ru'});
    resume.textContent = solo ? copy.model : 'Загрузка модели…';
    await tour.prepare(options);
    if (current !== session) return;
    entryPlace = tour.enter(spawnId, options);
    if (!solo) $('place-name').textContent = entryPlace;
    for (const id of ['throw-plane', 'use-door', 'solo-status']) $(id).hidden = !solo;
    $('tour').classList.add('live-view');
    $('snap').disabled = $('reset').disabled = false;
    resume.disabled = false;
    resume.hidden = true;
    resume.onclick = tour.resume;
    if ($('panel').open) tour.pause();
  } catch (error) {
    if (current !== session) return;
    console.error(error);
    resume.textContent = solo ? copy.retry : 'Не удалось открыть 3D · Повторить';
    resume.disabled = false;
    resume.onclick = () => openTour(button, solo);
  }
}
function stopTour() {
  ++session;
  tour?.leave();
  soloActive = false;
  $('tour').hidden = true;
}
function leaveTour() {
  if (soloActive) {
    location.replace('#play');
    return;
  }
  stopTour();
  $('home').hidden = false;
  entryButton?.focus();
}

const reportHashes = new Set(['#reports', '#top', '#tapes', '#board', '#send', '#contacts']);
function route() {
  const hash = location.hash;
  const previous = area;
  const wasTour = !$('tour').hidden;
  if (wasTour) stopTour();
  area = reportHashes.has(hash) ? 'reports' : hash === '#solo' ? 'solo' : 'play';
  const reports = area === 'reports';
  $('home').hidden = !reports;
  $('game-lobby').hidden = area !== 'play';
  $('nav-reports').hidden = reports;
  for (const link of document.querySelectorAll('[data-report-link]')) link.hidden = !reports;
  applyLanguage();
  if (area === 'solo') {
    openTour($('start-solo'), true);
  } else if (reports) {
    if (previous !== 'reports') {
      openReports();
      loadSchoolMap().then(({spawns}) => {
        for (const card of entryCards) {
          const spawn = spawns.find(point => point.id === card.dataset.spawn);
          card.querySelector('strong').textContent = spawn.name;
        }
      }).catch(() => {});
    }
    if (hash === '#reports') window.scrollTo(0, 0);
    else document.getElementById(hash.slice(1))?.scrollIntoView();
  } else {
    window.scrollTo(0, 0);
    if (wasTour) $('start-solo').focus();
  }
}
for (const button of document.querySelectorAll('[data-spawn]')) {
  button.onclick = () => openTour(button);
}
$('start-solo').onclick = () => { location.hash = 'solo'; };
$('throw-plane').onclick = () => tour?.throwPlane();
$('use-door').onclick = () => tour?.useDoor();
$('leave').onclick = leaveTour;
$('snap').onclick = () => {
  const y = tour.elevation();
  const place = entryPlace;
  leaveTour();
  prefillPlace(place, y);
};
window.addEventListener('hashchange', route);
route();
