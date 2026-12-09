// HUD for every game mode. Styles: dist/hud.css. Contract: docs/DESIGN.md.
// Game code either calls the returned API or dispatches `nis:*` CustomEvents on window;
// the HUD keeps no game state of its own beyond what it was last told.
import {hudCopy} from './hud-copy.js';

const EVENTS = ['modeChanged', 'interactAvailable', 'staminaChanged', 'proximityCount', 'anomalyCue',
  'timer', 'tasks', 'score', 'role', 'spectate', 'toast', 'voice', 'chat', 'results'];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

const pad = n => String(n).padStart(2, '0');
const clock = seconds => `${pad(Math.floor(seconds / 60))}:${pad(Math.floor(seconds % 60))}`;

export function createHud(root, {language = 'ru', onChat, onSpectate, onResults, roomSummary} = {}) {
  let text = hudCopy[language === 'en' ? 'en' : 'ru'];
  const hud = el('div', 'hud');
  hud.dataset.mode = 'free';

  const phase = el('div', 'hud-phase');
  const phaseName = el('span', 'hud-phase-name');
  const timer = el('span', 'hud-timer', '00:00');
  phase.append(phaseName, timer);

  const teams = el('div', 'hud-teams');
  const blue = el('span', 'hud-team blue');
  const red = el('span', 'hud-team red');
  const blueName = el('i'), blueScore = el('b', '', '0'), redName = el('i'), redScore = el('b', '', '0');
  blue.append(blueName, blueScore);
  red.append(redScore, redName);
  const round = el('span', 'hud-round');
  teams.append(blue, round, red);

  const tasks = el('section', 'hud-tasks');
  const tasksTitle = el('h3');
  const tasksCount = el('b');
  const taskList = el('ol');
  tasksTitle.append(el('span'), tasksCount);
  tasks.append(tasksTitle, taskList);

  const near = el('div', 'hud-near');
  const nearCount = el('b', '', '0');
  const nearLabel = el('span');
  near.append(nearCount, nearLabel);

  const stamina = el('div', 'hud-stamina');
  const staminaLabel = el('span', 'hud-stamina-label');
  const staminaBar = el('span', 'hud-stamina-bar');
  for (let i = 0; i < 10; i++) staminaBar.append(el('i'));
  stamina.append(staminaLabel, staminaBar);

  const prompt = el('p', 'hud-prompt');
  const promptKey = el('kbd');
  const promptText = el('span');
  prompt.append(promptKey, promptText);

  const spectate = el('div', 'hud-spectate');
  const spectateLabel = el('span', 'hud-spectate-label');
  const spectateName = el('b');
  const prev = el('button', 'hud-arrow', '◀'), next = el('button', 'hud-arrow', '▶');
  prev.type = next.type = 'button';
  prev.onclick = () => onSpectate?.(-1);
  next.onclick = () => onSpectate?.(1);
  spectate.append(prev, spectateLabel, spectateName, next);

  const voice = el('div', 'hud-voice');
  const mic = el('span', 'hud-chip hud-mic');
  const radio = el('span', 'hud-chip hud-radio');
  voice.append(mic, radio);

  const chat = el('section', 'hud-chat');
  const chatTitle = el('h3');
  const chatLog = el('ol');
  const chatForm = el('form');
  const chatInput = el('input');
  chatInput.maxLength = 120;
  chatInput.autocomplete = 'off';
  chatForm.append(chatInput);
  chatForm.onsubmit = event => {
    event.preventDefault();
    const message = chatInput.value.trim();
    if (message) onChat?.(message);
    chatInput.value = '';
  };
  chat.append(chatTitle, chatLog, chatForm);

  const role = el('div', 'hud-role');
  const toastBox = el('div', 'hud-toast');
  toastBox.setAttribute('role', 'status');
  const results = el('div', 'hud-results');

  (roomSummary ?? hud).append(phase, teams, tasks, near);
  hud.append(stamina, prompt, spectate, voice, chat, role, toastBox, results);
  root.append(hud);

  let phaseKey = '', endsAt = 0, frame = 0, staminaTimer = 0, roleTimer = 0, toastTimer = 0, cueTimer = 0;
  const show = (node, on) => node.classList.toggle('is-on', Boolean(on));

  function tick() {
    const left = Math.max(0, (endsAt - Date.now()) / 1000);
    timer.textContent = clock(Math.ceil(left));
    phase.classList.toggle('is-late', left > 0 && left <= 10);
    frame = left > 0 ? setTimeout(tick, 250) : 0;
  }

  const api = {
    element: hud,
    setLanguage(lang) {
      text = hudCopy[lang === 'en' ? 'en' : 'ru'];
      staminaLabel.textContent = text.stamina;
      nearLabel.textContent = text.nearby;
      tasksTitle.firstChild.textContent = text.tasks;
      blueName.textContent = text.teams.blue;
      redName.textContent = text.teams.red;
      spectateLabel.textContent = text.spectating;
      prev.setAttribute('aria-label', text.previous);
      next.setAttribute('aria-label', text.next);
      chatInput.placeholder = text.chatPlaceholder;
      chatInput.setAttribute('aria-label', text.chatPlaceholder);
      phaseName.textContent = text.phases[phaseKey] || '';
    },
    // mode: free | hunt | chaos | seek. role: student | monitor | seeker | hider | spectator.
    setMode({mode = 'free', role: who} = {}) {
      hud.dataset.mode = mode;
      if (who) hud.dataset.role = who; else delete hud.dataset.role;
    },
    // phase: wait | prep | search | round | final; endsAt: host clock in ms, already corrected for offset.
    setTimer({phase: name, endsAt: end} = {}) {
      phaseKey = name || '';
      phaseName.textContent = text.phases[phaseKey] || '';
      endsAt = end || 0;
      clearTimeout(frame);
      show(phase, endsAt);
      tick();
    },
    setCountdown({phase: name, seconds = 0} = {}) {
      clearTimeout(frame);
      phaseKey = name || '';
      phaseName.textContent = text.phases[phaseKey] || '';
      timer.textContent = clock(seconds);
      phase.classList.toggle('is-late', seconds > 0 && seconds <= 10 && phaseKey !== 'prep');
      show(phase, phaseKey);
    },
    setTeams({blue: b = 0, red: r = 0, round: label = ''} = {}) {
      blueScore.textContent = b;
      redScore.textContent = r;
      round.textContent = label;
      if (roomSummary) show(teams, true);
    },
    // needed: how many must be done (the Hunt quota can be one less than the list).
    setTasks(items = [], needed = items.length) {
      tasksCount.textContent = `${items.filter(item => item.done).length}/${needed}`;
      taskList.replaceChildren(...items.map(item => el('li', item.done ? 'done' : '', item.label)));
      show(tasks, items.length);
    },
    // Seekers get one number only: no direction, no names.
    setNearby(count) {
      nearCount.textContent = Number.isFinite(count) ? count : 0;
      show(near, Number.isFinite(count));
    },
    setStamina(value) {
      const level = Math.max(0, Math.min(1, value));
      const lit = Math.round(level * 10);
      [...staminaBar.children].forEach((cell, i) => cell.classList.toggle('on', i < lit));
      stamina.classList.toggle('is-low', level < 0.25);
      show(stamina, true);
      clearTimeout(staminaTimer);
      if (level >= 1) staminaTimer = setTimeout(() => show(stamina, false), 1400);
    },
    // {key: 'E', action: 'Открыть дверь'} or null.
    setPrompt(detail) {
      promptKey.textContent = detail?.key || '';
      promptText.textContent = detail?.action || '';
      show(prompt, detail?.action);
    },
    setSpectating(name) {
      spectateName.textContent = name || '';
      show(spectate, name);
    },
    showRole(who, name = '') {
      role.replaceChildren();
      const card = el('div', 'hud-badge');
      const head = el('p', 'hud-badge-head', text.badge);
      const photo = el('span', 'hud-badge-photo');
      const body = el('div', 'hud-badge-body');
      body.append(el('b', '', text.roles[who] || who), el('span', '', name), el('p', '', text.roleHints[who] || ''));
      card.append(head, photo, body);
      role.append(card);
      show(role, true);
      clearTimeout(roleTimer);
      roleTimer = setTimeout(() => show(role, false), 3800);
    },
    toast(message, ms = 4200) {
      toastBox.textContent = message;
      show(toastBox, message);
      clearTimeout(toastTimer);
      if (message) toastTimer = setTimeout(() => show(toastBox, false), ms);
    },
    setVoice(detail) {
      if (!detail) return show(voice, false);
      const {mic: micOn, radio: channel, talking} = detail;
      mic.textContent = `${text.mic} · ${micOn ? text.micOn : text.micOff}`;
      mic.classList.toggle('off', !micOn);
      radio.textContent = channel ? `${text.radio} · ${text.channel} ${channel}${talking ? ' · ' + text.talking : ''}` : '';
      radio.classList.toggle('talking', Boolean(talking));
      radio.hidden = !channel;
      show(voice, micOn != null || channel);
    },
    // channel: alive | spectators; the two are never mixed.
    setChat(detail) {
      if (!detail) return show(chat, false);
      const {channel = 'alive', messages = []} = detail;
      chatTitle.textContent = channel === 'spectators' ? text.chatSpectators : text.chatAlive;
      chat.dataset.channel = channel;
      chatLog.replaceChildren(...messages.slice(-6).map(({name, text: line}) => {
        const row = el('li');
        row.append(el('b', '', name + ': '), document.createTextNode(line));
        return row;
      }));
      show(chat, true);
    },
    showResults(detail) {
      results.replaceChildren();
      if (!detail) return show(results, false);
      const panel = el('div', 'hud-results-panel');
      panel.append(el('p', 'hud-results-title', text.results),
        el('h2', '', detail.title || (detail.draw ? text.draw : `${text.winners}: ${detail.winner}`)));
      const rows = el('ol');
      for (const row of detail.rows || []) {
        const item = el('li');
        item.append(el('span', '', row.name), el('b', '', row.score));
        rows.append(item);
      }
      const again = el('button', 'btn', text.again), lobby = el('button', 'ghost', text.toLobby);
      again.type = lobby.type = 'button';
      again.onclick = () => onResults?.('again');
      lobby.onclick = () => onResults?.('lobby');
      const actions = el('div', 'hud-results-actions');
      actions.append(again, lobby);
      panel.append(rows, actions);
      results.append(panel);
      show(results, true);
    },
    // A short tape glitch on the OSD. Skipped with reduced motion or the effects switch off.
    cue() {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('effects-off')) return;
      hud.classList.remove('is-cue');
      void hud.offsetWidth;
      hud.classList.add('is-cue');
      clearTimeout(cueTimer);
      cueTimer = setTimeout(() => hud.classList.remove('is-cue'), 700);
    },
    destroy() {
      for (const t of [frame, staminaTimer, roleTimer, toastTimer, cueTimer]) clearTimeout(t);
      for (const name of EVENTS) window.removeEventListener('nis:' + name, listeners[name]);
      roomSummary?.replaceChildren();
      hud.remove();
    },
  };

  const listeners = {
    modeChanged: ({detail}) => api.setMode(detail),
    interactAvailable: ({detail}) => api.setPrompt(detail),
    staminaChanged: ({detail}) => api.setStamina(detail?.value ?? 1),
    proximityCount: ({detail}) => api.setNearby(detail?.count),
    anomalyCue: () => api.cue(),
    timer: ({detail}) => api.setTimer(detail),
    tasks: ({detail}) => api.setTasks(detail?.items),
    score: ({detail}) => api.setTeams(detail),
    role: ({detail}) => api.showRole(detail?.role, detail?.name),
    spectate: ({detail}) => api.setSpectating(detail?.name),
    toast: ({detail}) => api.toast(detail?.text),
    voice: ({detail}) => api.setVoice(detail),
    chat: ({detail}) => api.setChat(detail),
    results: ({detail}) => api.showResults(detail),
  };
  for (const name of EVENTS) window.addEventListener('nis:' + name, listeners[name]);
  api.setLanguage(language);
  return api;
}

// Separate, per-session consent for the microphone and for voice effects. Resolves true or false.
export function askConsent(kind, language = 'ru') {
  const text = hudCopy[language === 'en' ? 'en' : 'ru'];
  const dialog = el('dialog', 'consent');
  const title = kind === 'voice' ? text.consentVoiceTitle : text.consentMicTitle;
  const body = kind === 'voice' ? text.consentVoiceText : text.consentMicText;
  const head = el('div', 'dialog-head');
  head.append(el('p', 'menu-osd', kind === 'voice' ? 'VOICE' : 'MIC'), el('h2', '', title));
  const allow = el('button', 'btn', text.allow), deny = el('button', 'ghost', text.deny);
  allow.type = deny.type = 'button';
  const actions = el('div', 'consent-actions');
  actions.append(deny, allow);
  dialog.append(head, el('p', 'consent-text', body), actions);
  document.body.append(dialog);
  dialog.showModal();
  return new Promise(resolve => {
    const finish = answer => { dialog.close(); dialog.remove(); resolve(answer); };
    allow.onclick = () => finish(true);
    deny.onclick = () => finish(false);
    dialog.oncancel = event => { event.preventDefault(); finish(false); };
  });
}

// Offer to lower graphics after a long FPS drop. Calls back with 'lower' or 'keep'.
export function suggestQuality(root, language = 'ru', onAnswer) {
  const text = hudCopy[language === 'en' ? 'en' : 'ru'];
  const box = el('div', 'hud-quality');
  box.setAttribute('role', 'alertdialog');
  const lower = el('button', 'btn small', text.qualityLower), keep = el('button', 'ghost small', text.qualityKeep);
  lower.type = keep.type = 'button';
  const finish = answer => { box.remove(); onAnswer?.(answer); };
  lower.onclick = () => finish('lower');
  keep.onclick = () => finish('keep');
  box.append(el('p', '', text.qualityText), lower, keep);
  root.append(box);
  return box;
}
