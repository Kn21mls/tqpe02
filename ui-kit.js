// Showcase (dist/ui-kit.html): drives the real HUD module with test events.
import {createHud, askConsent, suggestQuality} from './hud.js';

const $ = id => document.getElementById(id);
let language = 'ru';
const screen = $('kit-screen');

const swatches = [
  ['night', '#0b0c0a', 'фон'], ['surface', '#151612', 'панели'], ['surface-2', '#1c1d18', 'панели выше'], ['line-2', '#3f4036', 'линии'],
  ['paper', '#e8e2cd', 'текст'], ['paper-2', '#aaa48f', 'вторичный текст'], ['lamp', '#f4f6ea', 'свет, главное действие'],
  ['exit', '#ff4b3a', 'REC, выход, ошибки'], ['ok', '#72d394', 'принято'], ['amber', '#e2b04a', 'на проверке, скоро'],
  ['locker', '#2c536f', 'шкафчики, синие'], ['locker-red', '#8e2f27', 'шкафчики, красные'], ['wall', '#8fb1c9', 'стена, рация'], ['sign', '#23784a', 'указатели'],
];
$('swatches').replaceChildren(...swatches.map(([name, hex, use]) => {
  const card = document.createElement('div');
  card.className = 'swatch';
  card.innerHTML = `<i style="background:${hex}"></i><p><b>--${name}</b>${hex} · ${use}</p>`;
  return card;
}));

const demo = {
  ru: {
    player: 'night_owl', door: 'Открыть дверь', locker: 'Спрятаться в шкафчик',
    tasks: [['Включить свет в 305', true], ['Найти журнал в учительской', false], ['Закрыть окна в атриуме', false]],
    chat: [['ghost_02', 'я на третьем у шкафчиков'], ['kz_walker', 'журнал не нашёл, иду в 305']],
    spectators: [['night_owl', 'он прямо за дверью'], ['ghost_02', 'смотрю за kz_walker']],
    round: 'Баскетбол', event: 'Случайное событие: двойные очки 30 секунд', blue: 'Синие',
    rows: [['Синие', 14], ['Красные', 9]],
  },
  en: {
    player: 'night_owl', door: 'Open door', locker: 'Hide in the locker',
    tasks: [['Turn on the lights in 305', true], ['Find the register in the staff room', false], ['Close the atrium windows', false]],
    chat: [['ghost_02', 'third floor by the lockers'], ['kz_walker', 'no register here, heading to 305']],
    spectators: [['night_owl', 'he is right behind the door'], ['ghost_02', 'watching kz_walker']],
    round: 'Basketball', event: 'Random event: double points for 30 seconds', blue: 'Blue',
    rows: [['Blue', 14], ['Red', 9]],
  },
};

const hud = createHud(screen.querySelector('.kit-hud'), {
  language,
  onChat: message => emit('chat', {channel: 'alive', messages: [...demo[language].chat.map(([name, text]) => ({name, text})), {name: demo[language].player, text: message}]}),
  onSpectate: () => emit('spectate', {name: Math.random() > .5 ? 'ghost_02' : 'kz_walker'}),
  onResults: () => hud.showResults(null),
});
const emit = (name, detail) => window.dispatchEvent(new CustomEvent('nis:' + name, {detail: {v: 1, ...detail}}));
const minutes = n => Date.now() + n * 60000;
let loop = 0;

function clear() {
  clearInterval(loop);
  hud.setTimer({});
  hud.setTasks([]);
  hud.setNearby(NaN);
  hud.setPrompt(null);
  hud.setSpectating('');
  hud.setVoice(null);
  hud.setChat(null);
  hud.showResults(null);
  hud.toast('');
  hud.setTeams({});
  hud.setStamina(1);
}

const scenes = {
  'Свободная игра': () => {
    emit('modeChanged', {mode: 'free'});
    emit('interactAvailable', {key: 'E', action: demo[language].door});
    let level = 1, dir = -1;
    loop = setInterval(() => {
      level = Math.max(0, Math.min(1, level + dir * 0.08));
      if (level === 0 || level === 1) dir *= -1;
      emit('staminaChanged', {value: level});
    }, 260);
  },
  'Охота · ученик': () => {
    emit('modeChanged', {mode: 'hunt', role: 'student'});
    emit('role', {role: 'student', name: demo[language].player});
    emit('timer', {phase: 'round', endsAt: minutes(4.2)});
    emit('tasks', {items: demo[language].tasks.map(([label, done]) => ({label, done}))});
    emit('voice', {mic: true, radio: 1, talking: false});
    emit('chat', {channel: 'alive', messages: demo[language].chat.map(([name, text]) => ({name, text}))});
    emit('staminaChanged', {value: 0.55});
    loop = setInterval(() => emit('voice', {mic: true, radio: 1, talking: Math.random() > .5}), 1400);
  },
  'Охота · Дежурный': () => {
    emit('modeChanged', {mode: 'hunt', role: 'monitor'});
    emit('role', {role: 'monitor', name: 'ghost_02'});
    emit('timer', {phase: 'final', endsAt: Date.now() + 9500});
    emit('voice', {mic: false});
  },
  'Школьный хаос': () => {
    emit('modeChanged', {mode: 'chaos'});
    emit('timer', {phase: 'round', endsAt: minutes(1.5)});
    emit('score', {blue: 12, red: 9, round: demo[language].round});
    emit('toast', {text: demo[language].event});
    let blue = 12;
    loop = setInterval(() => emit('score', {blue: ++blue, red: 9, round: demo[language].round}), 2200);
  },
  'Прятки · прячусь': () => {
    emit('modeChanged', {mode: 'seek', role: 'hider'});
    emit('role', {role: 'hider', name: demo[language].player});
    emit('timer', {phase: 'prep', endsAt: Date.now() + 30000});
    emit('interactAvailable', {key: 'E', action: demo[language].locker});
  },
  'Прятки · ищу': () => {
    emit('modeChanged', {mode: 'seek', role: 'seeker'});
    emit('timer', {phase: 'search', endsAt: minutes(3)});
    let count = 2;
    emit('proximityCount', {count});
    loop = setInterval(() => emit('proximityCount', {count: count = Math.max(0, Math.min(5, count + (Math.random() > .5 ? 1 : -1)))}), 1600);
  },
  'Наблюдение': () => {
    emit('modeChanged', {mode: 'hunt', role: 'spectator'});
    emit('timer', {phase: 'round', endsAt: minutes(2)});
    emit('spectate', {name: 'kz_walker'});
    emit('chat', {channel: 'spectators', messages: demo[language].spectators.map(([name, text]) => ({name, text}))});
  },
};

const tabs = $('scene-tabs');
let current = Object.keys(scenes)[0];
const backdrop = screen.querySelector('img');
function play(name) {
  current = name;
  backdrop.src = /хаос|Наблюдение/.test(name) ? 'night-hall.webp' : 'night-gallery.webp';
  clear();
  scenes[name]();
  for (const tab of tabs.children) tab.setAttribute('aria-pressed', String(tab.textContent === name));
}
tabs.replaceChildren(...Object.keys(scenes).map(name => {
  const tab = document.createElement('button');
  tab.className = 'ghost';
  tab.type = 'button';
  tab.textContent = name;
  tab.onclick = () => play(name);
  return tab;
}));

const actions = [
  ['Сбой OSD (anomalyCue)', () => emit('anomalyCue', {kind: 'tape'})],
  ['Выдать роль', () => emit('role', {role: 'seeker', name: demo[language].player})],
  ['Объявление', () => emit('toast', {text: demo[language].event})],
  ['Итоги раунда', () => emit('results', {winner: demo[language].blue, rows: demo[language].rows.map(([name, score]) => ({name, score}))})],
];
$('scene-actions').replaceChildren(...actions.map(([label, run]) => {
  const button = document.createElement('button');
  button.className = 'ghost';
  button.type = 'button';
  button.textContent = label;
  button.onclick = run;
  return button;
}));

$('ask-mic').onclick = async () => { $('consent-answer').textContent = 'микрофон: ' + (await askConsent('mic', language) ? 'да' : 'нет'); };
$('ask-voice').onclick = async () => { $('consent-answer').textContent = 'голосовые эффекты: ' + (await askConsent('voice', language) ? 'да' : 'нет'); };
$('ask-quality').onclick = () => suggestQuality(screen, language, answer => { $('consent-answer').textContent = 'качество: ' + answer; });

$('kit-language').onclick = () => {
  language = language === 'ru' ? 'en' : 'ru';
  document.documentElement.lang = language;
  $('kit-language').textContent = language === 'ru' ? 'EN' : 'RU';
  hud.setLanguage(language);
  play(current);
};
play(current);
