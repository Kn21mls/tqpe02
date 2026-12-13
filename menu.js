// Main menu shell: screens, keyboard, camera OSD, lamp hum, effect level.
// Presentation only. Game state stays in app.js; this module reads the mode buttons it already updates
// (is-locked / is-active) and clicks the existing controls (#settings, #help).
import {gameModes} from './game-modes.js';
import {menuCopy, menuFrames} from './menu-copy.js';
import {createMenuHum, stopMenuHum} from './menu-hum.js';
import {readRoomCode} from './room-service.js';

const $ = id => document.getElementById(id);
const stored = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
const store = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
const pad = n => String(n).padStart(2, '0');
const unavailable = new Set(['survival', 'escape']);

let stage, language = 'ru', screen = 'title', roomTab = 'create';
let titleOpener, switchTimer;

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
  if (button.classList.contains('is-locked')) return lockedStatus(copy, button.dataset.availability);
  const definition = gameModes[mode];
  return definition?.solo && definition.multiplayer && button.dataset.availability === 'supported' ? copy.statusAvailable + ' · ' + copy.soloAndOnline
    : definition?.solo ? copy.statusAvailable + ' · 1' : copy.statusOnline + ' · ' + definition.minPlayers + '–' + definition.maxPlayers;
}

function lockedStatus(copy, state) {
  if (state === 'checking') return copy.statusChecking;
  if (state === 'legacy') return copy.statusLegacy;
  if (state === 'unreachable') return copy.statusUnreachable;
  return copy.statusOffline;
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
    const card = $('mode-' + chip.dataset.proxy);
    chip.setAttribute('aria-pressed', String(chip.dataset.proxy === mode));
    chip.dataset.availability = card.dataset.availability;
    // Selecting an unavailable mode is useful: it shows the reason and
    // can re-check network support. Only the create action is gated.
    const label = card.classList.contains('is-locked') ? chip.textContent + ' · ' + modeStatus(card) : chip.textContent;
    chip.setAttribute('aria-label', label);
    if (chip.dataset.proxy === mode) chip.setAttribute('aria-describedby', 'room-status');
    else chip.removeAttribute('aria-describedby');
  }
  if (mode && stage.dataset.feed !== mode) {
    stage.dataset.feed = mode;
    if (screen === 'play' || screen === 'room') {
      frameForScreen();
      transportClick(.86);
      if (screen === 'play' && effectsOn()) {
        const title = $('mode-title');
        title.getAnimations().forEach(a => a.cancel());
        title.animate([{opacity:.25,transform:'translateX(-8px)'},{opacity:1,transform:'none'}],
          {duration:270,easing:'ease-out'});
      }
    }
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
  for (const other of document.querySelectorAll('.cam')) {
    other.classList.toggle('is-active', other === cam);
    other.setAttribute('aria-pressed', String(other === cam));
  }
  const number = cam.querySelector('.cam-ch-no').textContent;
  $('mode-title').textContent = cam.querySelector('.cam-name').textContent;
  $('solo-intro').textContent = copy[cam.dataset.dev];
  $('selected-mode-number').textContent = (language === 'en' ? 'Mode ' : 'Режим ') + number;
  $('mode-player-count').textContent = copy.players + ': ' + copy.playersTbd;
  $('selected-mode-time').textContent = copy.statusDev;
  $('mode-opposition').hidden = true;
  $('start-solo').hidden = true;
  $('start-room').hidden = true;
  document.querySelector('.mode-meta .ready').hidden = true;
  $('dev-note').hidden = false;
  $('dev-note').textContent = copy.devNote;
}

// ---------------------------------------------------------------- screens
function renderRoomTabs() {
  for (const tabButton of document.querySelectorAll('#screen-room .tab')) {
    const active = tabButton.dataset.tab === roomTab;
    tabButton.id = 'room-tab-' + tabButton.dataset.tab;
    tabButton.setAttribute('aria-controls', 'room-pane-' + tabButton.dataset.tab);
    tabButton.setAttribute('aria-selected', String(active));
    tabButton.tabIndex = active ? 0 : -1;
  }
  for (const pane of document.querySelectorAll('#screen-room .pane')) {
    pane.id = 'room-pane-' + pane.dataset.pane;
    pane.setAttribute('aria-labelledby', 'room-tab-' + pane.dataset.pane);
    pane.hidden = pane.dataset.pane !== roomTab;
  }
  $('screen-room').dataset.tab = roomTab;
  $('screen-room').dispatchEvent(new Event('nis:room-tab'));
}

function show(next, {push = true, tab, focusTab = false} = {}) {
  if (tab) roomTab = tab;
  if (next === screen) {
    if (next === 'room' && tab) {
      renderRoomTabs();
      if (focusTab) $('room-tab-' + roomTab).focus({preventScroll: true});
    }
    return;
  }
  const previous = screen;
  screen = next;
  stage.classList.add('is-switching');
  clearTimeout(switchTimer);
  switchTimer = setTimeout(() => stage.classList.remove('is-switching'), 320);
  transportClick(next === 'title' ? .78 : 1);
  for (const section of document.querySelectorAll('.screen')) {
    const on = section.dataset.screenId === next;
    if (on) {
      section.hidden = false;
      section.classList.add('is-in');
    } else {
      section.classList.remove('is-in');
      section.hidden = true;
    }
  }
  if (next === 'room') {
    renderRoomTabs();
    const active = document.querySelector('.cam.is-active')?.dataset.mode;
    if (!active || active === 'free' || stage.dataset.devSel) pickMode('hunt');
  }
  stage.dataset.screen = next;
  frameForScreen();
  if (previous !== 'title' && next === 'title' && effectsOn()) {
    $('menu').animate([{opacity:.4},{opacity:1}],
      {duration:200,easing:'ease-out'});
  }
  for (const item of document.querySelectorAll('.m-item')) {
    const current = item.dataset.go === next && (next !== 'room' || item.dataset.tab === roomTab);
    item.toggleAttribute('aria-current', current);
  }
  $('menu').toggleAttribute('inert', next !== 'title');
  if (push && previous !== next) history.pushState({menu: next}, '');
  if (next === 'title') {
    // Resume keyboard navigation from the control that opened the first screen.
    const focus = titleOpener?.isConnected && !titleOpener.disabled ? titleOpener : $('menu-play');
    focus?.focus({preventScroll: true});
  } else if (next === 'room' && focusTab) {
    $('room-tab-' + roomTab).focus({preventScroll: true});
  } else {
    const target = document.querySelector(`#screen-${next}`);
    const focus = next === 'room' ? (roomTab === 'join' ? $('room-code') : $('create-room').disabled ? $('room-tab-create') : $('create-room'))
      : next === 'play' ? document.querySelector('.cam.is-active') : target.querySelector('.back');
    (focus && !focus.disabled && !focus.closest('[hidden]') ? focus : target.querySelector('.back'))
      ?.focus({preventScroll: next !== 'play'});
  }
}

// The real mode button lets app.js own selection and refresh network eligibility.
function pickMode(mode) {
  const button = $('mode-' + mode);
  if (!button) return;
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
  // Clear the planned dossier before the real card's own handler writes
  // its new title. A MutationObserver can run between separate listeners.
  stage.addEventListener('click', event => {
    if (event.target.closest('.cam[data-mode]')) delete stage.dataset.devSel;
  }, {capture: true});
  stage.addEventListener('click', event => {
    const go = event.target.closest('[data-go]');
    if (go) {
      if (go.dataset.go === 'title') back();
      else {
        if (screen === 'title' && go.matches('#menu .m-item')) titleOpener = go;
        show(go.dataset.go, {tab: go.dataset.tab});
      }
      return;
    }
    const action = event.target.closest('[data-action="settings"]');
    if (action) $('settings').click();
    const tabButton = event.target.closest('#screen-room .tab');
    if (tabButton) return show('room', {tab: tabButton.dataset.tab, focusTab: true});
    const chip = event.target.closest('.chip-mode');
    if (chip) return pickMode(chip.dataset.proxy);
    const dev = event.target.closest('.cam[data-dev]');
    if (dev) return showDev(dev);
    // A real mode: app.js has already refreshed the dossier.
    if (event.target.closest('.cam[data-mode]')) renderModes();
  });
  $('about-controls').addEventListener('click', () => $('help').click());
  stage.addEventListener('nis:room-retry', () => {
    show('room', {tab: 'join', push: false});
    $('room-code').focus({preventScroll:true});
  });
  stage.addEventListener('nis:menu-return', () => {
    const restore = screen === 'room' ? $('room-tab-' + roomTab)
      : screen === 'play' ? stage.querySelector('.cam.is-active')
      : screen === 'title' ? titleOpener ?? $('menu-play')
      : stage.querySelector(`#screen-${screen} .back`);
    restore?.focus();
  });
  $('screen-room').querySelector('.tabs').addEventListener('keydown', event => {
    const tabs = [...event.currentTarget.querySelectorAll('.tab')];
    const index = tabs.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
      : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length
      : event.key === 'ArrowRight' ? (index + 1) % tabs.length : -1;
    if (index < 0 || next < 0) return;
    event.preventDefault();
    show('room', {tab: tabs[next].dataset.tab, focusTab: true});
  });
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
    // CSS may make the channel bank 2, 4 or 7 columns. Use the
    // actual first row, rather than jumping across unrelated columns.
    const top = group[0].parentElement.offsetTop;
    const firstNewRow = active.closest('.cams') ? group.findIndex(button => button.parentElement.offsetTop !== top) : 1;
    const step = firstNewRow > 0 ? firstNewRow : active.closest('.cams') ? group.length : 1;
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
  renderRoomTabs();
  if (readRoomCode(new URLSearchParams(location.search).get('room'))) show('room', {tab: 'join', push: false});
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
  // Don't invalidate clocks hidden behind a live game. Only the foreground
  // archive needs a time, including immediately after opening pause.
  if (!stage.hidden) {
    const now = new Date();
    $('lobbyDate').textContent = stamp(now) + ' ' + time(now);
  } else if ($('pause-view').open && $('tour').classList.contains('live-view')) {
    const now = new Date();
    $('tourTime').textContent = time(now);
    const date = stamp(now);
    if ($('tourDate').textContent !== date) $('tourDate').textContent = date;
  }
}

function effectsOn() { return !document.documentElement.classList.contains('fx-off') && !matchMedia('(prefers-reduced-motion: reduce)').matches; }

function cycleFrame() {
  if (document.hidden || stage.hidden || screen !== 'title' || !effectsOn()) return;
  setFrame((frameIndex + 1) % menuFrames.length);
}

function frameForScreen() {
  if (screen === 'title') return;
  const channels = {free:0, hunt:2, chaos:3, seek:1, operators:3};
  setFrame(screen === 'about' ? 1 : screen === 'help' ? 3 : channels[stage.dataset.feed] ?? 0);
}

function setFrame(index) {
  if (frameIndex === index) return;
  const frames = [...stage.querySelectorAll('.bg')];
  frameIndex = index;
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

// A cut from the project's tape transport recording. One transient at a time,
// respecting the existing menu sound switch and leaving navigation synchronous.
let transport;
function transportClick(rate) {
  if (!gestured || !humWanted || stage.hidden || document.hidden || !transport) return;
  transport.currentTime = 0;
  transport.playbackRate = rate;
  transport.play().catch(() => {});
}

function wireCamera() {
  const backdrop = stage.querySelector('.stage-bg');
  const fine = matchMedia('(hover:hover) and (pointer:fine)');
  let pending = 0;
  function pan(x = 0, y = 0) {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => {
      backdrop.style.setProperty('--pan-x', x+'px');
      backdrop.style.setProperty('--pan-y', y+'px');
    });
  }
  stage.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse' && fine.matches && effectsOn() && !document.documentElement.classList.contains('fx-lite'))
      pan((.5-e.clientX/innerWidth)*22,(.5-e.clientY/innerHeight)*13);
  });
  stage.addEventListener('pointerleave', () => pan());
}

// ---------------------------------------------------------------- lamp hum
let audio, humNodes, humWanted = stored('nisHum', 'on') !== 'off', gestured = false;

function startHum() {
  if (!humWanted || !gestured || stage.hidden || document.hidden) return stopHum();
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  audio ??= new AudioContext();
  audio.resume?.();
  if (humNodes) return;
  humNodes = createMenuHum(audio);
}

function stopHum() {
  transport?.pause();
  if (!humNodes) return;
  stopMenuHum(audio, humNodes);
  humNodes = null;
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
  for (const button of stage.querySelectorAll('.cam[data-dev]')) {
    button.removeAttribute('aria-disabled');
    button.setAttribute('aria-pressed', 'false');
  }
  applyFx(['full', 'lite', 'off'].includes(stored('nisFx', 'full')) ? stored('nisFx', 'full') : 'full');
  $('fx-level').onchange = () => applyFx($('fx-level').value);
  $('hum-toggle').onclick = () => setHum(!humWanted);
  $('hum-setting').onchange = () => setHum($('hum-setting').checked);
  transport = new Audio('audio/transport.mp3');
  transport.volume = .27;
  wireCamera();
  wireNavigation();
  applyCopy();
  stage.dataset.ready = '1';
  new MutationObserver(applyCopy).observe(document.documentElement, {attributes: true, attributeFilter: ['lang']});
  for (const button of document.querySelectorAll('.cam')) new MutationObserver(renderModes).observe(button, {attributes: true, attributeFilter: ['class', 'data-availability']});
  new MutationObserver(() => {
    const sel = stage.dataset.devSel && document.querySelector(`.cam[data-dev="${stage.dataset.devSel}"]`);
    if (sel && $('mode-title').textContent !== sel.querySelector('.cam-name').textContent) showDev(sel);
  }).observe($('mode-title'), {childList: true, characterData: true, subtree: true});
  tick();
  new MutationObserver(tick).observe($('pause-view'), {attributes:true, attributeFilter:['open']});
  setInterval(tick, 1000);
  setInterval(cycleFrame, 19000);
  anomaly();
  // The hum starts only after the first interaction, and only while the menu itself is on screen.
  const unlock = () => { gestured = true; startHum(); };
  addEventListener('pointerdown', unlock, {once: true});
  addEventListener('keydown', unlock, {once: true});
  new MutationObserver(() => { tick(); stage.hidden ? stopHum() : startHum(); }).observe(stage, {attributes: true, attributeFilter: ['hidden']});
  document.addEventListener('visibilitychange', () => document.hidden ? stopHum() : startHum());
}
