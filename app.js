import {createHud} from './hud.js';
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

let selectedMode = 'solo';
let huntHud;
let huntChasing = false;

function updateModeCard() {
  const copy = gameCopy[gameLanguage];
  const huntSelected = selectedMode === 'hunt';
  $('mode-title').textContent = huntSelected ? copy.modeHunt : copy.title;
  $('solo-intro').textContent = huntSelected ? copy.huntIntro : copy.intro;
  $('selected-mode-number').textContent = huntSelected ? copy.modeLabel.replace('01', '02') : copy.modeLabel;
  $('selected-mode-time').textContent = huntSelected ? copy.huntDuration : copy.factTimer;
  for (const [id, mode] of [['mode-free', 'solo'], ['mode-hunt', 'hunt']]) {
    const selected = mode === selectedMode;
    $(id).classList.toggle('is-active', selected);
    $(id).setAttribute('aria-pressed', String(selected));
  }
}

function showHuntStatus(state) {
  if (!huntHud) return;
  const copy = gameCopy[gameLanguage];
  huntHud.setCountdown(state.result ? undefined : state);
  huntHud.setTasks(state.stations.map(({index, distance, arrow, done}) => ({
    done, label: done ? copy.huntTaskNames[index] : copy.huntTaskNames[index] + ' · ' + (arrow ? arrow + ' ' : '') + distance + ' ' + copy.unit
  })));
  huntHud.setPrompt(state.nearTask >= 0 ? {key: 'E', action: copy.huntUse} : null);
  if (state.chasing && !huntChasing) huntHud.toast(copy.huntSpotted);
  huntChasing = state.chasing;
  if (state.result) {
    huntHud.showResults({title: copy.huntResults[state.result], rows: [
      {name: copy.huntTaskScore, score: state.done.length + '/' + state.stations.length}
    ]});
    huntHud.element.querySelector('.hud-results-actions button')?.focus();
  }
}

function stopHuntHud() {
  huntHud?.destroy();
  huntHud = null;
  huntChasing = false;
}

function applyLanguage() {
  const gameArea = area !== 'reports';
  const language = gameArea ? gameLanguage : 'ru';
  const copy = gameCopy[language];
  document.documentElement.lang = language;
  document.title = 'NIS Files — ' + (gameArea ? copy.title : 'Неточности карты');
  $('nav-play').textContent = copy.play;
  $('nav-reports').textContent = copy.reports;
  $('open-reports').textContent = copy.profileLink;
  updateModeCard();
  $('hunt-use').textContent = copy.huntUseShort;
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
  localizeControls(language, gameArea, area === 'multiplayer', area === 'hunt');
  if (area === 'multiplayer') $('tour').setAttribute('aria-label', copy.roomTitle);
  if (area === 'hunt') $('tour').setAttribute('aria-label', copy.modeHunt);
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

async function openTour(button, mode) {
  const solo = mode === 'solo';
  const multiplayer = mode === 'multiplayer';
  const hunt = mode === 'hunt';
  gameActive = Boolean(mode);
  const copy = gameCopy[gameLanguage];
  const options = solo ? {mode: 'solo', language: gameLanguage, onStatus: showSoloStatus}
    : hunt ? {mode: 'hunt', language: gameLanguage, onStatus: showHuntStatus}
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
  $('place-name').textContent = multiplayer ? copy.roomTitle : solo ? copy.title : hunt ? copy.modeHunt : card.querySelector('strong').textContent;
  $('game-lobby').hidden = true;
  $('snap').hidden = gameActive;
  $('reset').hidden = hunt;
  $('room-game-status').hidden = !multiplayer;
  for (const id of ['throw-plane', 'touch-emote', 'solo-status', 'emote-controls', 'stamina']) $(id).hidden = true;
  $('home').hidden = true;
  $('tour').hidden = false;
  $('snap').disabled = $('reset').disabled = true;
  resume.disabled = true;
  resume.hidden = false;
  resume.textContent = gameActive ? copy.loading : 'Загрузка прогулки…';
  const tips = matchMedia('(pointer:coarse)').matches ? copy.touchTips : copy.tips;
  $('loading-tip').textContent = hunt ? copy.huntLoad : gameActive ? tips[Math.floor(Math.random() * tips.length)] : gameCopy.ru.walkTip;
  $('leave').focus();
  try {
    tour = await import('./tour.js');
    if (current !== session) return;
    tour.configure({...prefs, language: gameActive ? gameLanguage : 'ru'});
    resume.textContent = gameActive ? copy.model : 'Загрузка модели…';
    await tour.prepare(options);
    if (current !== session) return;
    if (hunt) {
      stopHuntHud();
      huntHud = createHud($('tour'), {language: gameLanguage, onResults(action) {
        if (action === 'lobby') leaveTour();
        else {
          stopTour();
          openTour(button, 'hunt');
        }
      }});
      huntHud.setMode({mode: 'hunt', role: 'student'});
    }
    entryPlace = tour.enter(spawnId, options);
    if (hunt) huntHud.showRole('student', currentPlayerName() || copy.guest);
    if (!gameActive) $('place-name').textContent = entryPlace;
    for (const id of ['throw-plane', 'touch-emote', 'solo-status', 'emote-controls', 'stamina']) $(id).hidden = !solo;
    if (hunt) $('stamina').hidden = false;
    $('tour').classList.add('live-view');
    $('snap').disabled = $('reset').disabled = false;
    resume.disabled = false;
    resume.hidden = true;
    resume.onclick = tour.resume;
    if ($('panel').open) tour.pause();
  } catch (error) {
    if (current !== session) return;
    stopHuntHud();
    console.error(error);
    resume.textContent = gameActive ? copy.retry : 'Не удалось открыть 3D · Повторить';
    resume.disabled = false;
    resume.onclick = () => openTour(button, mode);
  }
}
function stopTour() {
  ++session;
  tour?.leave();
  stopHuntHud();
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
    if (previous === 'multiplayer' || reportHashes.has(hash) || hash === '#solo' || hash === '#hunt') closeRoom();
    if (hash === '#multiplayer') history.replaceState(null, '', '#play');
    area = reportHashes.has(hash) ? 'reports' : hash === '#solo' ? 'solo' : hash === '#hunt' ? 'hunt' : 'play';
  }
  if (area === 'hunt' || area === 'solo') selectedMode = area;
  const reports = area === 'reports';
  $('home').hidden = !reports;
  $('game-lobby').hidden = area !== 'play';
  $('nav-reports').hidden = reports;
  for (const link of document.querySelectorAll('[data-report-link]')) link.hidden = !reports;
  applyLanguage();
  if (area === 'multiplayer') {
    openTour($('create-room'), 'multiplayer');
  } else if (area === 'solo') {
    openTour($('start-solo'), 'solo');
  } else if (area === 'hunt') {
    openTour($('start-solo'), 'hunt');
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
function startSelectedMode() {
  if (prefs['school-audio']) unlockSchoolAudio();
  location.hash = selectedMode;
}
for (const [id, mode] of [['mode-free', 'solo'], ['mode-hunt', 'hunt']]) {
  $(id).onclick = () => {
    if (selectedMode === mode) return startSelectedMode();
    selectedMode = mode;
    updateModeCard();
    $('start-solo').focus();
  };
}
$('start-solo').onclick = startSelectedMode;
$('play-emote').onclick = () => {
  $('panel').close();
  tour?.resume(false);
  tour?.playEmote();
};
$('touch-emote').onclick = () => tour?.playEmote();
$('throw-plane').onclick = () => tour?.throwPlane();
$('use-door').onclick = $('hunt-use').onclick = () => tour?.useDoor();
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
