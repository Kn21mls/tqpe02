// Title screen: scroll flies the camera through the school, the menu rides on it.
import {END, beats, clamp, easeIO, easeIn, easeOut, frameAt, lin, links, mix, modes, nextBeat, quadAt, quadMatrix, streamFlight, tv} from './landing-flight.js';
import {readyToLeave, receiveEarlyFiles} from './early-files.js';
import {countUsage} from './usage.js';
import {createMenuOutput} from './menu-hum.js';
import {readSoundMix, soundFader} from './sound-mix.js';

const FILM = '/landing/flight-dfed148984a0f718.bin';
const $ = id => document.getElementById(id);
const all = selector => [...document.querySelectorAll(selector)];
const read = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
const save = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
const root = document.documentElement, body = document.body;
const hero = $('hero'), title = $('title'), menu = $('menu'), cine = $('cine'), scene = $('scene'), canvas = $('film'), plate = $('plate'), fault = $('fault'), dusk = $('dusk');
const zone = $('zone'), plans = $('plans'), slogan = $('slogan'), sheet = $('sheet');
const cards = [...plans.querySelectorAll('li')], slides = [$('slide-1'), $('slide-2')], dots = [...$('dots').children];
const systemCalm = matchMedia('(prefers-reduced-motion: reduce)');

// ------------------------------------------------------------- preferences
let lang, calmWanted, anomalies, soundWanted, mode = 'hunt';
let quiet = false, wandering = false; // Files of a chosen Free Play, see headStart().
function recall() {
  lang = (read('nisLanguage', null) ?? read('nis-living-lang-v2', 'ru')) === 'en' ? 'en' : 'ru';
  calmWanted = read('nis-living-reduced-v2', 'false') === 'true';
  anomalies = read('nis-living-light-v1', 'true') !== 'false';
  soundWanted = read('nisHum', 'on') !== 'off';
}
recall();
const calm = () => calmWanted || systemCalm.matches;

// ---------------------------------------------------------------- language
const words = all('[data-en]').map(el => ({el, ru: el.textContent, en: el.dataset.en}));
const labels = all('[data-en-label]').map(el => ({el, ru: el.getAttribute('aria-label'), en: el.dataset.enLabel}));
const say = (ru, en) => lang === 'en' ? en : ru;
function translate() {
  root.lang = lang;
  for (const {el, ...text} of words) el.textContent = text[lang];
  for (const {el, ...text} of labels) el.setAttribute('aria-label', text[lang]);
  document.title = say('NIS Files — школа после уроков', 'NIS Files: school after hours');
  showSettings();
  chooseMode(mode);
  layout();
}

// ------------------------------------------------------------- the mode
function chooseMode(next) {
  mode = next;
  body.dataset.mode = mode;
  const to = links(mode, location.search), solo = links('free', location.search).solo;
  for (const a of all('[data-play]')) a.href = to.play(mode);
  for (const a of all('[data-room305]')) a.href = solo;
  for (const a of all('a[data-mode]')) a.href = to.play(a.dataset.mode);
  for (const a of all('[data-rooms]')) a.href = to.room(a.dataset.rooms);
  for (const li of cards) {
    const card = li.firstElementChild, chosen = mode !== 'hunt' && card.dataset.mode === mode;
    card.classList.toggle('is-chosen', chosen);
    if (chosen) card.setAttribute('aria-current', 'true'); else card.removeAttribute('aria-current');
  }
  $('chosen').hidden = mode === 'hunt';
  $('chosen').textContent = cards[modes.indexOf(mode)].querySelector('strong').textContent;
  headStart();
}

// ------------------------------------------------------------------- film
// `ready` lists the frames that have arrived, in play order; the film plays over
// those alone, so it covers the whole flight early and only gets smoother.
const times = [], blobs = [], ready = [], pictures = new Map(), decoding = new Set();
const HELD = 16;
let pen = canvas.getContext('2d', {alpha: false}), drawn = '', shown = -1, heading = 1;
const inReady = () => frameAt(ready.map(i => times[i]), T);
async function loadFilm() {
  if (navigator.connection?.saveData) return;
  const response = await fetch(FILM);
  if (!response.ok || !response.body) throw new Error('Menu film unavailable: ' + response.status);
  await streamFlight(response.body, header => {
    canvas.width = header.width;
    canvas.height = header.height;
    for (const {t} of header.frames) times.push(t);
  }, (i, bytes) => {
    blobs[i] = new Blob([bytes], {type: 'image/webp'});
    const after = ready.findIndex(j => j > i), place = after < 0 ? ready.length : after;
    ready.splice(place, 0, i);
    if (Math.abs(place - inReady().i) < 3) wake(true);
  });
}
function decode(i) {
  if (!blobs[i] || pictures.has(i) || decoding.has(i) || decoding.size > 3) return;
  decoding.add(i);
  createImageBitmap(blobs[i]).then(picture => {
    pictures.set(i, picture);
    // Only the frames around the camera stay decoded; a full set would be a gigabyte.
    while (pictures.size > HELD) {
      const here = inReady().i, away = j => Math.abs(ready.indexOf(j) - here);
      const far = [...pictures.keys()].reduce((a, b) => away(a) >= away(b) ? a : b);
      pictures.get(far).close();
      pictures.delete(far);
    }
  }).catch(() => { blobs[i] = null; ready.splice(ready.indexOf(i), 1); }).finally(() => { decoding.delete(i); wake(true); });
}
function drawFilm() {
  if (!ready.length) return;
  const {i: at, k} = inReady(), i = ready[at], next = ready[at + 1];
  for (const step of [0, 1, 2, 3, 4, 5, -1, -2]) decode(ready[at + step * heading]);
  let a = i;
  if (!pictures.has(a)) { // Outrunning the decoder: show the closest frame there is.
    a = [...pictures.keys()].reduce((x, y) => x < 0 || Math.abs(y - i) < Math.abs(x - i) ? y : x, -1);
    if (a < 0) return;
  }
  const blend = a === i && pictures.has(next) ? Math.round(k * 24) / 24 : 0;
  const key = a + ':' + next + ':' + blend;
  if (key === drawn) return;
  drawn = key;
  shown = times[a];
  pen.globalAlpha = 1;
  pen.drawImage(pictures.get(a), 0, 0);
  if (blend) {
    pen.globalAlpha = blend;
    pen.drawImage(pictures.get(next), 0, 0);
  }
  canvas.classList.add('is-on');
}

// Only this screen moves while the room is at rest: twelve small pictures a second.
const hiss = $('tv').getContext('2d'), snow = hiss.createImageData(160, 90);
let hissTimer = 0;
function drawHiss() {
  hissTimer = 0;
  if (T < 5.2 || T > 7.1 || calm() || document.hidden) return;
  const glow = .82 + Math.random() * .18, roll = Math.random() * 90;
  for (let y = 0, i = 0; y < 90; y++) {
    const band = Math.abs(y - roll) < 5 ? 1.18 : 1;
    for (let x = 0; x < 160; x++, i += 4) {
      const v = (70 + Math.random() * 165) * glow * band;
      snow.data[i] = v * .93; snow.data[i + 1] = v; snow.data[i + 2] = v * .96; snow.data[i + 3] = 255;
    }
  }
  hiss.putImageData(snow, 0, 0);
  hissTimer = setTimeout(drawHiss, 84);
}
function placeHiss() {
  // Never over a picture of some other place while the room is still loading.
  const on = shown > 4.9 && shown < 7.3 && !calm() ? lin(T, 5.2, 5.3) * (1 - lin(T, 6.95, 7.1)) : 0;
  show($('tv'), on, on ? `matrix3d(${quadMatrix(160, 90, quadAt(tv, T)).map(v => +v.toFixed(7))})` : '');
  if (on && !hissTimer) drawHiss();
}

// ----------------------------------------------------------------- layout
let S = 1, wide = 1600, left = 0, high = 900, legible = 1, rows = false, plansBox = [0, 0], zoneHeight = 0, slogans = 0;
function layout() {
  const w = cine.clientWidth, h = cine.clientHeight;
  S = Math.max(w / 1600, h / 900);
  wide = w / S;
  high = innerHeight / S;
  left = 800 - wide / 2;
  // On a phone the 1600 px board is drawn small: enlarge what has to be read.
  legible = clamp(.86 / S, 1, 1.75);
  rows = wide < 1180 || S < .7;
  plans.classList.toggle('plans--rows', rows);
  const columns = wide / legible > 710 ? 2 : 1;
  plans.style.setProperty('--columns', columns);
  plans.style.width = rows ? Math.min(columns === 2 ? 820 : 420, (wide - 40) / legible) + 'px' : '';
  const ul = plans.querySelector('ul');
  plansBox = [ul.scrollWidth, plans.offsetHeight];
  zoneHeight = zone.offsetHeight;
  slogans = slogan.offsetWidth;
  zone.classList.toggle('is-open', matchMedia('(hover: none)').matches);
  root.style.setProperty('--s-number', S);
  scene.style.transform = `scale(${S}) translate(-800px,-450px)`;
  wake(true);
}
const fx = (x, width, pad = 24) => Math.min(Math.max(x, left + pad), left + wide - width - pad);

function show(el, opacity, transform, blur = 0) {
  const on = opacity > .01;
  // Inherit, so nothing inside a hidden group can show through or take focus.
  el.style.visibility = on ? 'inherit' : 'hidden';
  if (!on) return;
  el.style.opacity = opacity.toFixed(3);
  if (transform) el.style.transform = transform;
  el.style.filter = blur > .05 ? `blur(${blur.toFixed(2)}px)` : '';
}
const eye = {x: 800, y: 440};
function placeSign(el, q, down, size, fadeIn) {
  const s = 1 / Math.max(.06, 1 - q), turn = easeIO(lin(T, 2.8, 4.3));
  const blur = Math.max(0, s - 2.6) * 1.6 / s;
  el.style.fontSize = (wide < 760 ? size * .74 : size) + 'px';
  show(el, clamp(fadeIn) * (1 - lin(s, 5.5, 9)),
    `translate(${eye.x + turn * 900}px,${eye.y + down * s}px) translate(-50%,-50%) scale(${s.toFixed(4)})`, blur);
}

// ------------------------------------------------------------------ paint
let T = 0, slideMix = 0, slideManual = null;
function paint() {
  drawFilm();
  placeHiss();
  const leaving = lin(T, .22, .8);
  show(hero, 1 - leaving, `translateX(${(leaving * -22).toFixed(1)}px)`);
  show(title, 1 - leaving, `scale(${(1 + easeIn(leaving) * .5).toFixed(4)})`); // It passes overhead.
  document.querySelector('.logo').style.visibility = leaving > .9 ? 'inherit' : 'hidden';
  show(dusk, watched ? 1 - lin(T, .02, .4) : 0); // Walk on, and the lamps come back for you.
  placeSign($('sign-a'), easeIn(lin(T, 0, 1.65)) * .93, -40, 34, lin(T, .25, .6));
  placeSign($('sign-b'), mix(-1.4, .93, easeIn(lin(T, 1.5, 3.4))), -34, 30, lin(T, 1.5, 1.9));

  const wIn = easeOut(lin(T, 4.35, 5.1)), wOut = easeIn(lin(T, 5.95, 6.5));
  // A narrow phone has no wall to spare: the line sits above the card instead.
  const above = wide < 760, zTop = 450 - high / 2, bar = zTop + 64 / S;
  const sk = Math.min(1, (wide - 72) / slogans / 1.17); // Turned towards us, its far end grows by a sixth.
  show(slogan, wIn * (1 - wOut) * .94,
    `translate(${fx(1000, slogans * sk * 1.17) - wOut * 420 + (1 - wIn) * 260}px,${Math.max(118, bar + (wide < 1000 ? 56 : 18))}px) perspective(900px) rotateY(-10deg) scale(${sk.toFixed(3)})`,
    (1 - wIn) * 6 + wOut * 8);

  const zIn = easeOut(lin(T, 3.95, 4.3)), zOut = lin(T, 5.85, 6.15);
  const zk = legible * (.94 + .06 * zIn);
  const zy = Math.min(above ? 430 : 330, zTop + high - zoneHeight * zk - (above ? 110 : 40));
  show(zone, zIn * (1 - zOut),
    `translate(${fx(170, 330 * zk) - zOut * 160}px,${zy}px) perspective(1000px) rotateY(${above ? 6 : 16}deg) scale(${zk.toFixed(4)})`,
    (1 - zIn) * 10 + zOut * 12);
  zone.style.pointerEvents = zIn * (1 - zOut) > .5 ? 'auto' : 'none';

  const pOut = easeIn(lin(T, 7.35, 7.95)), [pw, ph] = plansBox;
  const fit = (rows ? legible : Math.min(1.12, (wide - 100) / pw)) * (1 - pOut * .45);
  const free = 450 + (rows ? 26 : 34);
  show(plans, lin(T, 6.05, 6.1) * (1 - lin(T, 7.6, 7.95)),
    `translate(${800 - pw * fit / 2 - pOut * 40}px,${free - ph * fit / 2 + pOut * 60}px) scale(${fit.toFixed(4)})`);
  const ready = T > 6.35 && T < 7.5;
  plans.style.pointerEvents = ready ? 'auto' : 'none';
  cards.forEach((li, i) => {
    const k = easeOut(lin(T, 6.05 + i * .11, 6.4 + i * .11));
    show(li, k, rows ? `translateY(${((1 - k) * 34).toFixed(1)}px)`
      : `perspective(1200px) rotateY(-12deg) translateY(${((1 - k) * 34).toFixed(1)}px) scale(${.86 + i * .035})`, (1 - k) * 10);
  });

  const oIn = easeOut(lin(T, 7.75, 8.15)), auto = lin(T, 8.85, 9.3);
  if (T < 8.8) slideManual = null;
  const goal = slideManual ?? auto;
  slideMix = calm() || slideManual === null ? goal : Math.abs(goal - slideMix) < .004 ? goal : slideMix + (goal - slideMix) * .12;
  show($('over'), oIn);
  show(slides[0], oIn * (1 - lin(slideMix, 0, .5)), `translate(${-slideMix * 180}px,-50%) scale(${1.2 - .2 * oIn})`, slideMix * 8);
  show(slides[1], lin(slideMix, .5, 1), `translate(${(1 - slideMix) * 180}px,-50%)`, (1 - slideMix) * 8);
  slides[0].style.pointerEvents = oIn > .6 && slideMix < .4 ? 'auto' : 'none';
  slides[1].style.pointerEvents = slideMix > .6 ? 'auto' : 'none';
  show($('arrows'), lin(T, 8.75, 9));
  show($('dots'), oIn);
  dots.forEach((dot, i) => dot.classList.toggle('is-on', i === Math.round(slideMix)));
  $('next').style.opacity = T > 8.7 ? 0 : 1;
  $('next').style.visibility = T > 8.7 ? 'hidden' : 'visible';
  $('next').classList.toggle('is-named', T < .3);
  $('stage').classList.toggle('is-open-way', T < END - .12);
  return slideMix !== goal;
}

// One loop, asleep whenever nothing on the page is moving.
let p = 0, raf = 0, last = 0, dirty = true, trip = null;
const depth = () => Math.max(1, root.scrollHeight - innerHeight);
function wake(repaint = false) {
  dirty ||= repaint;
  if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(tick); }
}
function tick(now) {
  raf = 0;
  const dt = Math.min(.05, Math.max(0, now - last) / 1000);
  last = now;
  if (trip) {
    const k = clamp((now - trip.start) / trip.length);
    scrollTo(0, mix(trip.from, trip.to, easeIO(k)) * depth());
    if (k === 1) trip = null;
  }
  const target = clamp(scrollY / depth());
  if (target !== p) heading = target > p ? 1 : -1;
  p = calm() ? target : p + (target - p) * (1 - Math.exp(-dt * 7));
  if (Math.abs(target - p) < 2e-5) p = target;
  const moved = T !== p * END;
  T = p * END;
  let settling = false;
  if (moved || dirty) { dirty = false; settling = paint(); }
  if (moved && T > .1) quietLamps();
  if (settling) dirty = true;
  if (trip || p !== target || settling) wake();
}
export function fly(to) {
  const from = clamp(scrollY / depth()), end = clamp(to / END);
  if (calm()) return scrollTo(0, end * depth());
  trip = {from, to: end, start: performance.now(), length: clamp(Math.abs(end - from) * END * 620, 700, 3600)};
  wake();
}
const stay = () => { trip = null; };
addEventListener('scroll', () => wake(), {passive: true});
addEventListener('wheel', stay, {passive: true});
addEventListener('touchstart', stay, {passive: true});
addEventListener('resize', layout);

// ------------------------------------------------- the lamps, one by one
// Stay on the first frame and the corridor dies towards you from its far end.
// Each time a few lamps stutter somebody stands under the last lit ones, nearer
// than before; when the light settles there is nobody, only less corridor.
// After the last loss the lamps return and it starts over. Nothing leaps out.
const losses = [['corridor-fault', 'watch-1'], ['watch-2', 'watch-3'], ['watch-4', 'watch-5'], ['watch-1', '']];
const stutter = [[0, 0], [.02, .85], [.05, .15], [.09, 1], [.16, .5], [.18, 1], [.78, 1], [.82, .3], [.86, .9], [.9, 0], [1, 0]];
let faultTimer = 0, faulty = null, dimmed = [], watched = 0; // `watched`: how many losses are behind us.
function quietLamps() {
  if (faulty) { faulty.cancel(); for (const words of dimmed) words.cancel(); faulty = null; dimmed = []; syncSound(); }
}
function planFault(wait = (watched ? 14000 : 7000) + Math.random() * 9000) {
  clearTimeout(faultTimer);
  if (!anomalies || calm()) { watched = 0; wake(true); return quietLamps(); }
  faultTimer = setTimeout(runFault, wait);
}
async function runFault() {
  if (T < .03 && !document.hidden && !sheet.open) {
    try {
      const [seen, left] = losses[watched], rest = new Image();
      fault.src = '/landing/' + seen + '.webp';
      if (left) rest.src = '/landing/' + left + '.webp';
      await Promise.all([fault.decode(), left && rest.decode()]);
      if (T < .03 && anomalies && !calm() && !document.hidden) {
        const timing = {duration: left ? 2300 : 900}, run = steps => steps.map(([offset, opacity]) => ({offset, opacity, easing: 'steps(1)'}));
        faulty = fault.animate(run(stutter), timing);
        // The words are lit by the same lamps.
        dimmed = [hero, title].map(words => words.animate(run(stutter.map(([at, k]) => [at, 1 - k * .5])), timing));
        syncSound();
        output?.click(.5);
        const mine = faulty;
        // Behind the flickering picture the resting one is already darker.
        setTimeout(() => {
          if (faulty !== mine) return;
          watched = (watched + 1) % losses.length;
          if (left) dusk.src = rest.src;
          wake(true);
        }, timing.duration * .4);
        await faulty.finished;
        faulty = null; dimmed = [];
        syncSound();
      }
    } catch { faulty = null; dimmed = []; }
  }
  planFault();
}

// ------------------------------------------------------------------ sound
let output, gestured = false, away = false, air, airGain;
function mixer() {
  try { return readSoundMix(JSON.parse(localStorage.tapeSettings || '{}').soundMix); } catch { return readSoundMix(); }
}
function syncSound() {
  const open = gestured && soundWanted && !away && !document.hidden;
  if (!output && open) {
    const Audio_ = window.AudioContext || window.webkitAudioContext;
    if (!Audio_) return;
    try {
      const audio = new Audio_();
      output = createMenuOutput(audio, new Audio('audio/transport.mp3'));
      // Through the graph, like the clicks: phones ignore an element's own volume.
      const clip = new Audio('audio/after-hours-air-109c39ab.mp3');
      clip.loop = true;
      airGain = audio.createGain();
      audio.createMediaElementSource(clip).connect(airGain).connect(audio.destination);
      air = clip;
    } catch { if (!output) return; }
  }
  const level = mixer();
  output?.update(open, faulty ? {...level, ambience: level.ambience * .35} : level);
  if (!air) return;
  airGain.gain.value = soundFader(level.master) * soundFader(level.ambience) * .5;
  if (open) air.play().catch(() => {}); else air.pause();
}
function setSound(wanted) {
  soundWanted = wanted;
  save('nisHum', wanted ? 'on' : 'off');
  syncSound();
  showSettings();
}
function unlock(event) {
  if (gestured || event.isTrusted === false) return;
  gestured = true;
  // The sound button's own press is handled by its click.
  if (!event.target.closest?.('#sound, #sound-setting')) syncSound();
}
addEventListener('pointerup', unlock);
addEventListener('keydown', unlock);

// --------------------------------------------------------------- settings
function showSettings() {
  const state = (button, on, text = on ? say('Вкл.', 'On') : say('Выкл.', 'Off')) => {
    button.setAttribute('aria-pressed', String(on));
    button.querySelector('b').textContent = text;
  };
  $('language').querySelector('b').textContent = say('Русский', 'English');
  $('sound').setAttribute('aria-pressed', String(soundWanted));
  state($('sound-setting'), soundWanted);
  state($('anomalies'), anomalies && !calm());
  $('anomalies').disabled = calm();
  state($('motion'), calm(), systemCalm.matches ? say('Вкл. (система)', 'On (system)') : undefined);
  $('motion').disabled = systemCalm.matches;
  $('fullscreen').hidden = !document.fullscreenEnabled;
  state($('fullscreen'), Boolean(document.fullscreenElement));
  root.classList.toggle('is-calm', calm());
}
$('language').onclick = () => {
  lang = lang === 'ru' ? 'en' : 'ru';
  save('nisLanguage', lang);
  save('nis-living-lang-v2', lang);
  translate();
};
$('sound').onclick = $('sound-setting').onclick = () => setSound(!soundWanted);
$('anomalies').onclick = () => { anomalies = !anomalies; save('nis-living-light-v1', String(anomalies)); showSettings(); planFault(); };
$('motion').onclick = () => { calmWanted = !calmWanted; save('nis-living-reduced-v2', String(calmWanted)); showSettings(); planFault(); wake(true); };
$('fullscreen').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen()).catch(() => {});
document.addEventListener('fullscreenchange', showSettings);
systemCalm.addEventListener('change', () => { showSettings(); planFault(); wake(true); });
$('open-menu').onclick = () => { sheet.showModal(); sheet.scrollTop = 0; };
$('open-settings').onclick = () => { sheet.showModal(); $('language').focus(); sheet.scrollTop = sheet.scrollHeight; };
sheet.addEventListener('click', event => { if (event.target === sheet) sheet.close(); });

// ------------------------------------------------------------- navigation
for (const button of all('[data-fly]')) button.onclick = () => fly(beats[button.dataset.fly]);
for (const button of all('[data-slide]')) button.onclick = () => { slideManual = Number(button.dataset.slide); wake(true); };
const onward = (direction = 1) => fly(nextBeat(trip ? trip.to * END : T, direction));
$('next').onclick = () => onward();
// Until somebody has moved, the arrow stirs now and then: the way on is there.
const stir = setInterval(() => {
  if (T > .3) return clearInterval(stir);
  if (!calm() && !document.hidden) $('next').querySelector('svg').animate({transform: ['none', 'translateY(4px)', 'none']}, {duration: 900, iterations: 2, easing: 'ease-in-out'});
}, 9000);
// A press anywhere on the picture walks on. Not beside a button, where it is a miss.
$('stage').addEventListener('click', event => {
  if (event.target.closest('a, button, .nav, .zone, .plans, .menu, .slide__go')) return;
  onward();
});

// Enter plays the chosen mode, 1-4 choose one. Arrows move along the menu, and
// once it is behind, between the beats.
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.metaKey || event.ctrlKey || sheet.open) return;
  const onPage = event.target === body || event.target === root;
  if (event.key === 'Enter') {
    if (!onPage || event.shiftKey || event.repeat) return;
    event.preventDefault();
    $('enter-game').click();
  } else if (/^[1-9]$/.test(event.key) && modes[event.key - 1] && !event.repeat) {
    chooseMode(modes[event.key - 1]);
    output?.click(1);
    fly(beats.modes);
  } else if (T < .2 && !trip && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
    event.preventDefault();
    const lines = [...menu.children].filter(line => line.offsetParent), at = lines.indexOf(document.activeElement);
    lines[(Math.max(0, at) + (event.key === 'ArrowDown' ? 1 : -1) + lines.length) % lines.length].focus();
    output?.click(1.6);
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || (onPage && event.key === ' ')) {
    event.preventDefault();
    if (!trip || !event.repeat) onward(event.key === 'ArrowUp' || event.shiftKey ? -1 : 1);
  } else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && T > 8.75) {
    slideManual = event.key === 'ArrowRight' ? 1 : 0;
    wake(true);
  }
});
document.addEventListener('visibilitychange', () => {
  root.classList.toggle('is-away', document.hidden);
  syncSound();
  if (document.hidden) clearTimeout(faultTimer); else { planFault(); wake(true); }
});
addEventListener('pagehide', () => { away = true; syncSound(); });
addEventListener('pageshow', event => {
  away = false;
  // Back from the game: the same page wakes up, but settings may have changed there.
  if (event.persisted) { recall(); translate(); planFault(); }
  syncSound();
});

// ------------------------------------------------------------------ start
function grain() {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 256;
  const ink = tile.getContext('2d'), noise = ink.createImageData(256, 256);
  for (let i = 0; i < noise.data.length; i += 4) {
    // Light and dark specks with their own transparency: no blend mode to pay for.
    const v = Math.random() - .5;
    noise.data[i] = noise.data[i + 1] = noise.data[i + 2] = v > 0 ? 255 : 0;
    noise.data[i + 3] = Math.abs(v) * (v > 0 ? 26 : 58);
  }
  ink.putImageData(noise, 0, 0);
  tile.toBlob(blob => { if (blob) root.style.setProperty('--grain', `url(${URL.createObjectURL(blob)})`); });
}
translate();
grain();
planFault();
document.fonts?.ready.then(layout);
document.fonts?.addEventListener?.('loadingdone', layout);
const settled = loadFilm().catch(error => console.warn(error.message)); // The still corridor stays.
// Then the first files of Free Play, only for a visitor who has chosen it.
function headStart() {
  if (!quiet || wandering || mode !== 'free') return;
  wandering = true;
  receiveEarlyFiles(() => mode !== 'free').catch(() => {}).finally(() => { wandering = false; });
}
// Start pressed in the middle of a large file: let it finish first, if that is quicker.
addEventListener('click', event => {
  const link = event.target.closest?.('a[href^="/room-305/"]');
  if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (link.getAttribute('aria-busy') === 'true') return event.preventDefault();
  const last = readyToLeave();
  if (!last) return;
  event.preventDefault();
  link.setAttribute('aria-busy', 'true');
  last.then(() => { link.removeAttribute('aria-busy'); location.assign(link.href); });
});
// A Hunt's first files, one at a time and after everything this page needs.
addEventListener('load', () => settled.then(() => setTimeout(() => receiveEarlyFiles(() => mode === 'free', 'hunt').then(() => { quiet = true; headStart(); }).catch(() => {}), 1200)));
countUsage('visit');
