import {unlockSchoolAudio} from './school-audio.js';
import {currentPlayerName, openReports, prefillPlace} from './portal.js';
import {loadSchoolMap} from './school-map.js';
import {createRoom} from './multiplayer.js';
import {gameCopy} from './game-copy.js';
import {localizeControls, panelTitle} from './game-controls.js';

const $ = id => document.getElementById(id);
const prefs = {quality: 'medium', fov: 72, counter: false, effects: true, 'school-audio': true};
try { Object.assign(prefs, JSON.parse(localStorage.tapeSettings || '{}')); } catch {}

let tour, entryButton, entryPlace;
let session = 0;
let gameLanguage = 'ru';
try { if (localStorage.getItem('nisLanguage') === 'en') gameLanguage = 'en'; } catch {}
let area = 'play';
let gameActive = false;
let room, roomStatus = '', roomGuest = false;

function renderRoom() {
  const copy = gameCopy[gameLanguage];
  $('room-status').textContent = copy[roomStatus] || '';
  $('room-game-status').textContent = copy[roomStatus] || '';
  $('room-status').dataset.state = $('room-game-status').dataset.state = roomStatus;
  $('create-room').disabled = $('join-room-submit').disabled = Boolean(room);
  $('cancel-room').hidden = !room;
  if (!room) $('room-invite').hidden = true;
}

function closeRoom() {
  room?.close();
  room = null;
  roomStatus = '';
  renderRoom();
}

async function startRoom(code) {
  if (room) return;
  roomGuest = Boolean(code);
  roomStatus = 'room-starting';
  let next;
  try {
    next = createRoom({
      onCode(invite) {
        if (room !== next || code) return;
        $('room-invite-code').textContent = invite;
        $('copy-room').textContent = gameCopy[gameLanguage].roomCopy;
        $('room-invite').hidden = false;
        roomStatus = 'room-waiting';
        renderRoom();
      },
      onStatus(status) {
        if (room !== next) return;
        if (status === 'room-connected') {
          roomStatus = status;
          location.hash = 'multiplayer';
        } else {
          room = null;
          roomStatus = status;
          tour?.remotePose(null);
        }
        renderRoom();
      },
      onPose(pose) { if (room === next && area === 'multiplayer') tour?.remotePose(pose); },
    });
    room = next;
    renderRoom();
    const map = await loadSchoolMap();
    if (room === next) next.start(map.version, code);
  } catch {
    if (next && room !== next) return;
    closeRoom();
    roomStatus = 'room-server';
    renderRoom();
  }
}

$('create-room').onclick = () => startRoom();
$('cancel-room').onclick = closeRoom;
$('join-room').onsubmit = event => {
  event.preventDefault();
  startRoom($('room-code').value.trim().toUpperCase());
};
$('copy-room').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('room-invite-code').textContent);
    $('copy-room').textContent = gameCopy[gameLanguage].roomCopied;
  } catch {
    const range = document.createRange();
    range.selectNodeContents($('room-invite-code'));
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
  }
};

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
  $('play-emote').textContent = copy.emote;
  $('emote-choice').setAttribute('aria-label', copy.emoteChoice);
  for (const [index, option] of [...$('emote-choice').options].entries()) option.textContent = copy.emotes[index];
  $('stamina').setAttribute('aria-label', copy.stamina);
  $('touch-crouch').textContent = copy.crouch;
  $('touch-emote').textContent = language === 'en' ? 'Emote' : 'Эмоция';
  $('emote-label').textContent = copy.emoteChoice;
  $('game-menu').textContent = language === 'en' ? 'Menu' : 'Меню';
  for (const [id, key] of Object.entries({
    'room-title': 'roomTitle', 'room-code-label': 'roomCode', 'join-room-submit': 'roomJoin',
    'create-room': 'roomCreate', 'cancel-room': 'roomCancel', 'copy-room': 'roomCopy'
  })) $(id).textContent = copy[key];
  for (const element of document.querySelectorAll('[data-copy]')) {
    const text = copy[element.dataset.copy];
    if (typeof text === 'string') element.textContent = text;
  }
  renderRoom();
  $('game-language').value = gameLanguage;
  $('throw-plane').textContent = language === 'en' ? 'Throw' : 'Бросок';
  $('use-door').textContent = language === 'en' ? 'Door' : 'Дверь';
  $('leave').textContent = gameArea ? copy.leave : 'К обзору';
  document.querySelector('[data-pause="leave"]').textContent = gameArea ? copy.pauseExit : 'Вернуться к обзору';
  localizeControls(language, gameArea, area === 'multiplayer');
  if (area === 'multiplayer') $('tour').setAttribute('aria-label', copy.roomTitle);
  updateGameProfile();
}
$('game-language').onchange = () => {
  gameLanguage = $('game-language').value;
  try { localStorage.setItem('nisLanguage', gameLanguage); } catch {}
  applyLanguage();
};

// One OSD line per value; "in flight" comes from data-flying in CSS, a bot challenge is a note line.
function showSoloStatus({bots, throws, inFlight, lastDistance, bestDistance, challenger, botDistance}) {
  const c = gameCopy[gameLanguage];
  const rows = [[c.bots, bots], [c.throws, throws]];
  for (const [label, distance] of [[c.last, lastDistance], [c.best, bestDistance]]) {
    if (distance != null) rows.push([label, distance.toLocaleString(gameLanguage, {maximumFractionDigits: 1}) + ' ' + c.unit]);
  }
  if (botDistance != null) rows.push([c.botThrow, botDistance.toLocaleString(gameLanguage, {maximumFractionDigits: 1}) + ' ' + c.unit]);
  const status = $('solo-status');
  status.replaceChildren(...rows.map(([label, value]) => {
    const row = document.createElement('span');
    const name = document.createElement('i');
    const amount = document.createElement('b');
    name.textContent = label;
    amount.textContent = value;
    row.append(name, amount);
    return row;
  }));
  if (challenger) {
    const note = document.createElement('span');
    note.className = 'readout-note';
    note.textContent = c.botChallenge;
    status.append(note);
  }
  status.dataset.flying = c.flying;
  status.classList.toggle('in-flight', inFlight);
}

function applySettings() {
  document.documentElement.classList.toggle('effects-off', !prefs.effects);
  $('angle').value = prefs.fov + '°';
  $('fps').hidden = !prefs.counter;
  tour?.configure({...prefs, language: area === 'reports' ? 'ru' : gameLanguage});
}
for (const id of ['quality', 'fov', 'counter', 'effects', 'school-audio']) {
  const input = $(id);
  if (input.type === 'checkbox') input.checked = prefs[id];
  else input.value = prefs[id];
  input.oninput = () => {
    prefs[id] = input.type === 'checkbox' ? input.checked : input.value;
    if (id === 'school-audio' && input.checked) unlockSchoolAudio();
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
function openPanel(help, actions = false) {
  tour?.pause();
  $('panelTitle').textContent = actions ? $('game-menu').textContent : panelTitle(area === 'reports' ? 'ru' : gameLanguage, help);
  $('game-actions').hidden = !actions;
  $('options').hidden = help || actions;
  $('instructions').hidden = !help || actions;
  $('panel').showModal();
}
$('game-menu').onclick = () => openPanel(false, true);
$('settings').onclick = () => openPanel(false);
$('help').onclick = () => openPanel(true);
$('close').onclick = () => $('panel').close();
for (const button of document.querySelectorAll('[data-pause]')) {
  button.onclick = () => button.dataset.pause === 'leave' ? leaveTour() : openPanel(button.dataset.pause === 'help');
}
$('panel').addEventListener('close', () => {
  if (!$('game-actions').hidden && !$('tour').hidden && $('tour').classList.contains('live-view')) {
    tour?.resume(false);
  }
});

async function openTour(button, solo = false, multiplayer = false) {
  gameActive = solo || multiplayer;
  const copy = gameCopy[gameLanguage];
  const options = solo ? {mode: 'solo', language: gameLanguage, onStatus: showSoloStatus}
    : multiplayer ? {mode: 'multiplayer', language: gameLanguage, guest: roomGuest, sendPose: pose => room?.send(pose)}
    : undefined;
  const current = ++session;
  entryButton = button;
  const spawnId = gameActive ? undefined : button.dataset.spawn;
  const resume = $('resume');
  const card = gameActive ? entryCards[0] : entryCards.find(entry => entry.dataset.spawn === spawnId);
  $('tape-still').src = card.querySelector('img').src;
  $('tour').classList.remove('live-view');
  $('load-meter').removeAttribute('value');
  $('place-name').textContent = multiplayer ? copy.roomTitle : solo ? copy.title : card.querySelector('strong').textContent;
  $('game-lobby').hidden = true;
  $('snap').hidden = gameActive;
  $('room-game-status').hidden = !multiplayer;
  for (const id of ['throw-plane', 'touch-emote', 'solo-status', 'emote-controls', 'stamina']) $(id).hidden = true;
  $('home').hidden = true;
  $('tour').hidden = false;
  $('snap').disabled = $('reset').disabled = true;
  resume.disabled = true;
  resume.hidden = false;
  resume.textContent = gameActive ? copy.loading : 'Загрузка прогулки…';
  const tips = matchMedia('(pointer:coarse)').matches ? copy.touchTips : copy.tips;
  $('loading-tip').textContent = gameActive ? tips[Math.floor(Math.random() * tips.length)] : gameCopy.ru.walkTip;
  $('leave').focus();
  try {
    tour = await import('./tour.js');
    if (current !== session) return;
    tour.configure({...prefs, language: gameActive ? gameLanguage : 'ru'});
    resume.textContent = gameActive ? copy.model : 'Загрузка модели…';
    await tour.prepare(options);
    if (current !== session) return;
    entryPlace = tour.enter(spawnId, options);
    if (!gameActive) $('place-name').textContent = entryPlace;
    for (const id of ['throw-plane', 'touch-emote', 'solo-status', 'emote-controls', 'stamina']) $(id).hidden = !solo;
    $('tour').classList.add('live-view');
    $('snap').disabled = $('reset').disabled = false;
    resume.disabled = false;
    resume.hidden = true;
    resume.onclick = tour.resume;
    if ($('panel').open) tour.pause();
  } catch (error) {
    if (current !== session) return;
    console.error(error);
    resume.textContent = gameActive ? copy.retry : 'Не удалось открыть 3D · Повторить';
    resume.disabled = false;
    resume.onclick = () => openTour(button, solo, multiplayer);
  }
}
function stopTour() {
  ++session;
  tour?.leave();
  gameActive = false;
  if ($('panel').open) $('panel').close();
  $('tour').hidden = true;
}
function leaveTour() {
  if (gameActive) {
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
  if (hash === '#multiplayer' && roomStatus === 'room-connected' && room) area = 'multiplayer';
  else {
    if (previous === 'multiplayer' || reportHashes.has(hash) || hash === '#solo') closeRoom();
    if (hash === '#multiplayer') history.replaceState(null, '', '#play');
    area = reportHashes.has(hash) ? 'reports' : hash === '#solo' ? 'solo' : 'play';
  }
  const reports = area === 'reports';
  $('home').hidden = !reports;
  $('game-lobby').hidden = area !== 'play';
  $('nav-reports').hidden = reports;
  for (const link of document.querySelectorAll('[data-report-link]')) link.hidden = !reports;
  applyLanguage();
  if (area === 'multiplayer') {
    openTour($('create-room'), false, true);
  } else if (area === 'solo') {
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
  button.onclick = () => {
    if (prefs['school-audio']) unlockSchoolAudio();
    openTour(button);
  };
}
$('start-solo').onclick = $('mode-free').onclick = () => {
  if (prefs['school-audio']) unlockSchoolAudio();
  location.hash = 'solo';
};
$('play-emote').onclick = () => {
  $('panel').close();
  tour?.resume(false);
  tour?.playEmote();
};
$('touch-emote').onclick = () => tour?.playEmote();
$('throw-plane').onclick = () => tour?.throwPlane();
$('use-door').onclick = () => tour?.useDoor();
$('leave').onclick = leaveTour;
$('snap').onclick = () => {
  $('panel').close();
  const y = tour.elevation();
  const place = entryPlace;
  leaveTour();
  prefillPlace(place, y);
};
window.addEventListener('hashchange', route);
window.addEventListener('pagehide', closeRoom);
route();
