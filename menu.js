// Main menu shell: screens, keyboard, camera OSD, lamp hum, effect level.
// Presentation only. Game state stays in app.js; this module reads the mode buttons it already updates
// (is-locked / is-active) and clicks the existing controls (#settings, #help).
import {gameModes} from './game-modes.js';
import {menuCopy, menuFrames} from './menu-copy.js';

const $ = id => document.getElementById(id);
const stored = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
const store = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
const pad = n => String(n).padStart(2, '0');
const unavailable = new Set(['operators', 'survival', 'escape']);

let stage, language = 'ru', screen = 'title', roomTab = 'create';

const lang = () => document.documentElement.lang === 'en' ? 'en' : 'ru';

// ---------------------------------------------------------------- copy
function applyCopy() {
  language = lang();
  const copy = menuCopy[language];
  for (const element of document.querySelectorAll('[data-m]')) {
    const text = copy[element.dataset.m];
    if (typeof text === 'string') element.textContent = text;
  }
  const nav = document.querySelector('[data-m-label]');
  if (nav) nav.setAttribute('aria-label', copy[nav.dataset.mLabel]);
  $('about-body').replaceChildren(...copy.aboutBody.map(text => Object.assign(document.createElement('p'), {textContent: text})));
  $('help-body').replaceChildren(...copy.helpBody.map(text => Object.assign(document.createElement('p'), {textContent: text})));
  $('about-facts').replaceChildren(...copy.aboutFacts.map(text => Object.assign(document.createElement('li'), {textContent: text})));
  const fx = $('fx-level');
  if (fx) {
    fx.closest('label').firstChild.textContent = copy.fxLabel;
    [...fx.options].forEach((option, index) => { option.textContent = [copy.fxFull, copy.fxLite, copy.fxOff][index]; });
  }
  const hum = $('hum-setting');
  if (hum) hum.closest('label').firstChild.textContent = copy.humLabel + ' ';
  renderCamera();
  renderModes();
  renderKeys();
  renderHum();
  const sel = stage.dataset.devSel && document.querySelector(`.cam[data-dev="${stage.dataset.devSel}"]`);
  if (sel) showDev(sel);
}

function modeStatus(button) {
  const copy = menuCopy[language], mode = button.dataset.mode || button.dataset.dev;
  if (unavailable.has(mode)) return copy.statusDev;
  if (button.classList.contains('is-locked')) return copy.statusOffline;
  const definition = gameModes[mode];
  return definition?.solo && definition.multiplayer ? copy.statusAvailable + ' · ' + copy.soloAndOnline
    : definition?.solo ? copy.statusAvailable + ' · 1' : copy.statusOnline + ' · ' + definition.minPlayers + '–' + definition.maxPlayers;
}

function renderModes() {
  for (const button of document.querySelectorAll('.cam')) {
    const state = button.querySelector('.cam-state');
    state.textContent = modeStatus(button);
    state.dataset.kind = unavailable.has(button.dataset.mode || button.dataset.dev) ? 'dev' : button.classList.contains('is-locked') ? 'off' : 'on';
    if (!button.querySelector('img')) {
      const image = new Image();
      image.alt = '';
      image.decoding = 'async';
      image.loading = 'lazy';
      image.src = button.dataset.img;
      button.prepend(image);
    }
  }
  const mode = document.querySelector('.cam.is-active')?.dataset.mode;
  for (const chip of document.querySelectorAll('.chip-mode')) {
    chip.setAttribute('aria-pressed', String(chip.dataset.proxy === mode));
    chip.disabled = $('mode-' + chip.dataset.proxy).classList.contains('is-locked');
  }
  const note = $('dev-note');
  const gated = Boolean(stage.dataset.devSel || (mode && unavailable.has(mode)));
  note.hidden = !gated;
  note.textContent = menuCopy[language].devNote;
}

// A planned mode has no mode object in the game code, so its dossier is filled here.
function showDev(cam) {
  const copy = menuCopy[language];
  stage.dataset.devSel = cam.dataset.dev;
  for (const other of document.querySelectorAll('.cam')) other.classList.toggle('is-active', other === cam);
  const number = cam.querySelector('.cam-ch-no').textContent;
  $('mode-title').textContent = cam.querySelector('.cam-name').textContent;
  $('solo-intro').textContent = copy[cam.dataset.dev];
  $('selected-mode-number').textContent = (language === 'en' ? 'Mode ' : 'Режим ') + number;
  $('mode-player-count').textContent = copy.players + ': ' + copy.playersTbd;
  $('selected-mode-time').textContent = copy.statusDev;
  $('mode-opposition').hidden = true;
  $('dev-note').hidden = false;
  $('dev-note').textContent = copy.devNote;
}

// ---------------------------------------------------------------- screens
function show(next, {push = true, tab} = {}) {
  if (tab) roomTab = tab;
  if (next === screen && !tab) return;
  const previous = screen;
  screen = next;
  stage.classList.add('is-switching');
  setTimeout(() => stage.classList.remove('is-switching'), 320);
  for (const section of document.querySelectorAll('.screen')) {
    const on = section.dataset.screenId === next;
    if (on) {
      section.hidden = false;
      requestAnimationFrame(() => section.classList.add('is-in'));
    } else {
      section.classList.remove('is-in');
      section.hidden = true;
    }
  }
  if (next === 'room') {
    $('screen-room').dataset.tab = roomTab;
    for (const tabButton of document.querySelectorAll('#screen-room .tab')) tabButton.setAttribute('aria-selected', String(tabButton.dataset.tab === roomTab));
    for (const pane of document.querySelectorAll('#screen-room .pane')) pane.hidden = pane.dataset.pane !== roomTab;
    const active = document.querySelector('.cam.is-active')?.dataset.mode;
    if (!active || ['free', 'operators'].includes(active) || stage.dataset.devSel) pickMode('hunt');
  }
  stage.dataset.screen = next;
  for (const item of document.querySelectorAll('.m-item')) {
    const current = item.dataset.go === next && (next !== 'room' || item.dataset.tab === roomTab);
    item.toggleAttribute('aria-current', current);
  }
  $('menu').toggleAttribute('inert', next !== 'title' && matchMedia('(max-width: 1000px)').matches);
  if (push && previous !== next) history.pushState({menu: next}, '');
  if (next === 'title') document.querySelector('.m-item[aria-current], #menu-play')?.focus({preventScroll: true});
  else {
    const target = document.querySelector(`#screen-${next}`);
    const focus = next === 'room' ? (roomTab === 'join' ? $('room-code') : $('create-room')) : next === 'play' ? document.querySelector('.cam.is-active') : target.querySelector('.back');
    setTimeout(() => (focus && !focus.closest('[hidden]') ? focus : target.querySelector('.back'))?.focus({preventScroll: true}), 60);
  }
}

// Rooms need a networked mode. Clicking the real mode button keeps app.js the only owner of the selection
// (it would start a solo round if the same mode were clicked twice, so an active mode is never re-clicked).
function pickMode(mode) {
  const button = $('mode-' + mode);
  if (button.classList.contains('is-active') || button.classList.contains('is-locked')) return;
  delete stage.dataset.devSel;
  button.click();
  renderModes();
}

function back() {
  if (screen === 'title') return;
  if (history.state?.menu) history.back();
  else show('title', {push: false});
}

function wireNavigation() {
  stage.addEventListener('click', event => {
    const go = event.target.closest('[data-go]');
    if (go) {
      if (go.dataset.go === 'title') back();
      else show(go.dataset.go, {tab: go.dataset.tab});
      return;
    }
    const action = event.target.closest('[data-action="settings"]');
    if (action) $('settings').click();
    const tabButton = event.target.closest('#screen-room .tab');
    if (tabButton) show('room', {tab: tabButton.dataset.tab});
    const chip = event.target.closest('.chip-mode');
    if (chip) return pickMode(chip.dataset.proxy);
    const dev = event.target.closest('.cam[data-dev]');
    if (dev) return showDev(dev);
    // A real mode: app.js has already refreshed the dossier.
    if (event.target.closest('.cam[data-mode]')) { delete stage.dataset.devSel; renderModes(); }
  });
  $('about-controls').addEventListener('click', () => $('help').click());
  window.addEventListener('popstate', () => {
    if (location.hash === '#solo' || location.hash === '#hunt' || location.hash === '#multiplayer') return;
    if (screen !== (history.state?.menu || 'title')) show(history.state?.menu || 'title', {push: false});
  });
  document.addEventListener('keydown', event => {
    if (stage.hidden || document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape' && screen !== 'title') { event.preventDefault(); back(); return; }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const active = document.activeElement;
    const group = active?.closest('.menu-list') ? [...document.querySelectorAll('.menu-list .m-item')]
      : active?.closest('.cams') ? [...document.querySelectorAll('.cam')] : null;
    if (!group) return;
    event.preventDefault();
    const step = active.closest('.cams') ? 2 : 1;
    const next = group[(group.indexOf(active) + (event.key === 'ArrowDown' ? step : -step) + group.length) % group.length];
    next.focus();
  });
  // Cams: left/right too.
  document.addEventListener('keydown', event => {
    if ((event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || !document.activeElement?.closest?.('.cams')) return;
    const group = [...document.querySelectorAll('.cam')];
    const index = group.indexOf(document.activeElement);
    group[(index + (event.key === 'ArrowRight' ? 1 : -1) + group.length) % group.length].focus();
    event.preventDefault();
  });
  // Invitation link: open straight on the join tab.
  if (/^[A-Fa-f0-9]{10}$/.test(new URLSearchParams(location.search).get('room') || '')) show('room', {tab: 'join', push: false});
}

function renderKeys() {
  const keys = $('cam-osd-keys') || document.querySelector('.cam-keys');
  if (!keys) return;
  const copy = menuCopy[language];
  keys.textContent = matchMedia('(pointer:coarse)').matches ? '' : `↑↓ ${copy.hintMove} · Enter ${copy.hintOk} · Esc ${copy.hintBack}`;
}

// ---------------------------------------------------------------- camera OSD
let frameIndex = 0;
const stamp = date => `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;
const time = date => `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;

function renderCamera() {
  $('cam-ch').textContent = `CH ${pad(frameIndex + 1)} · ${menuFrames[frameIndex][language]}`;
}

function tick() {
  const now = new Date();
  $('clock').textContent = time(now);
  $('lobbyDate').textContent = stamp(now) + ' ' + time(now);
  if (!$('tour').hidden) {
    $('tourTime').textContent = time(now);
    $('tourDate').textContent = stamp(now);
  }
}

function effectsOn() { return !document.documentElement.classList.contains('fx-off') && !matchMedia('(prefers-reduced-motion: reduce)').matches; }

function cycleFrame() {
  if (document.hidden || stage.hidden || !effectsOn()) return;
  const frames = [...stage.querySelectorAll('.bg')];
  frameIndex = (frameIndex + 1) % frames.length;
  frames.forEach((frame, index) => frame.classList.toggle('is-on', index === frameIndex));
  renderCamera();
}

// A rare, quiet fault in the picture: the frame slips for a moment and the label drops out.
function anomaly() {
  const delay = 28000 + Math.random() * 50000;
  setTimeout(() => {
    if (!document.hidden && !stage.hidden && effectsOn()) {
      stage.classList.add('has-glitch');
      setTimeout(() => stage.classList.remove('has-glitch'), 180 + Math.random() * 160);
    }
    anomaly();
  }, delay);
}

// ---------------------------------------------------------------- effect level
function applyFx(level) {
  const root = document.documentElement;
  root.classList.toggle('fx-off', level === 'off');
  root.classList.toggle('fx-lite', level === 'lite');
  const select = $('fx-level');
  if (select) select.value = level;
  store('nisFx', level);
}

// ---------------------------------------------------------------- lamp hum (WebAudio, no files)
let audio, humNodes, humWanted = stored('nisHum', 'on') !== 'off', gestured = false;

function startHum() {
  if (!humWanted || !gestured || stage.hidden || document.hidden) return stopHum();
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  audio ??= new AudioContext();
  audio.resume?.();
  if (humNodes) return;
  const master = audio.createGain();
  master.gain.value = 0;
  const filter = audio.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 520;
  const oscillators = [[100, .5], [150, .22], [300, .06]].map(([frequency, level]) => {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = frequency === 100 ? 'sine' : 'triangle';
    oscillator.frequency.value = frequency;
    gain.gain.value = level;
    oscillator.connect(gain).connect(filter);
    oscillator.start();
    return oscillator;
  });
  // Slow wobble, like a tired ballast.
  const lfo = audio.createOscillator(), lfoGain = audio.createGain();
  lfo.frequency.value = .18;
  lfoGain.gain.value = .004;
  lfo.connect(lfoGain).connect(master.gain);
  lfo.start();
  filter.connect(master).connect(audio.destination);
  master.gain.setTargetAtTime(.03, audio.currentTime, 1.4);
  humNodes = {master, oscillators: [...oscillators, lfo]};
}

function stopHum() {
  if (!humNodes) return;
  const {master, oscillators} = humNodes;
  humNodes = null;
  master.gain.setTargetAtTime(0, audio.currentTime, .3);
  setTimeout(() => { for (const oscillator of oscillators) try { oscillator.stop(); } catch {} }, 1200);
}

function renderHum() {
  const copy = menuCopy[language];
  const toggle = $('hum-toggle');
  toggle.setAttribute('aria-pressed', String(humWanted));
  $('hum-state').textContent = humWanted ? copy.soundOn : copy.soundOff;
  $('hum-setting').checked = humWanted;
}

function setHum(wanted) {
  humWanted = wanted;
  store('nisHum', wanted ? 'on' : 'off');
  gestured = true;
  wanted ? startHum() : stopHum();
  renderHum();
}

// ---------------------------------------------------------------- init
export function initMenu() {
  stage = $('game-lobby');
  applyFx(['full', 'lite', 'off'].includes(stored('nisFx', 'full')) ? stored('nisFx', 'full') : 'full');
  $('fx-level').onchange = () => applyFx($('fx-level').value);
  $('hum-toggle').onclick = () => setHum(!humWanted);
  $('hum-setting').onchange = () => setHum($('hum-setting').checked);
  wireNavigation();
  applyCopy();
  stage.dataset.ready = '1';
  new MutationObserver(applyCopy).observe(document.documentElement, {attributes: true, attributeFilter: ['lang']});
  for (const button of document.querySelectorAll('.cam')) new MutationObserver(renderModes).observe(button, {attributes: true, attributeFilter: ['class']});
  new MutationObserver(() => {
    const sel = stage.dataset.devSel && document.querySelector(`.cam[data-dev="${stage.dataset.devSel}"]`);
    if (sel && $('mode-title').textContent !== sel.querySelector('.cam-name').textContent) showDev(sel);
  }).observe($('mode-title'), {childList: true, characterData: true, subtree: true});
  tick();
  setInterval(tick, 1000);
  setInterval(cycleFrame, 19000);
  anomaly();
  // The hum starts only after the first interaction, and only while the menu itself is on screen.
  const unlock = () => { gestured = true; startHum(); };
  addEventListener('pointerdown', unlock, {once: true});
  addEventListener('keydown', unlock, {once: true});
  new MutationObserver(() => stage.hidden ? stopHum() : startHum()).observe(stage, {attributes: true, attributeFilter: ['hidden']});
  document.addEventListener('visibilitychange', () => document.hidden ? stopHum() : startHum());
}
