import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

const dist = new URL('../dist/', import.meta.url);
const gamePaths = String.raw`<script>
(() => {
  const {search, hash} = location;
  const params = new URLSearchParams(search);
  if (params.has('room') || params.has('play-mode') ||
    ['#play', '#solo', '#hunt', '#reports', '#multiplayer'].includes(hash)) {
    location.replace('/index.html' + search + hash);
  }
  // The language chosen anywhere on the site.
  try {
    const lang = localStorage.getItem('nisLanguage');
    if (lang === 'ru' || lang === 'en') localStorage.setItem('nis-living-lang-v2', lang);
  } catch {}
})();
</script>`;
const controls = await readFile(new URL('./living-controls.css', import.meta.url), 'utf8');
// The same fonts and «turn your phone» screen as every other page.
const title = await readFile(new URL('welcome.html', dist), 'utf8');
const shared = pattern => title.match(pattern)?.[0] ?? (() => { throw Error('welcome.html lost ' + pattern); })();
// The scene's own list used to repeat the game modes; it now names the places it shows.
const fonts = shared(/<link rel="stylesheet" href="https:\/\/fonts[^\n]+/) + shared(/<link rel="stylesheet" href="\/turn-phone\.css">/);
const turnPhone = shared(/<aside id="turn-phone">[\s\S]*?<\/aside>/);
const style = `${fonts}<style id="living-controls">${controls}</style>`;
const playLink = `<a id="enter-game" href="/room-305/index.html#hunt">
  <span lang="ru">Играть</span><span lang="en">Play</span>
</a>`;
const roomLinks = `<div class="room-links">
  <a id="open-title" href="/welcome.html"><span lang="ru">← Меню</span><span lang="en">← Menu</span></a>
</div>`;
const previewLabel = `<svg class="preview-eye" viewBox="0 0 24 24" aria-hidden="true">
  <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>
</svg><strong id="preview-label"><b lang="ru">Осмотреться</b><b lang="en">Look around</b></strong>`;
// The preview owns its preference and updates <html lang> on the target.
// Mirror only explicit changes as the click bubbles, never on page load.
const languageBridge = String.raw`<script id="living-language">
document.getElementById('settings').addEventListener('click', event => {
  if (!event.target.closest('#language')) return;
  const {lang} = document.documentElement;
  if (lang !== 'ru' && lang !== 'en') return;
  try { localStorage.setItem('nisLanguage', lang); } catch {}
});
</script>`;
// A Hunt's first files, one at a time and after everything this page needs.
const early = String.raw`<script id="living-early">
addEventListener('load', () => setTimeout(async () => {
  if (navigator.connection?.saveData) return;
  try {
    for (const url of await (await fetch('/room-305/early.json')).json()) {
      await (await fetch(url, {priority: 'low'})).arrayBuffer();
    }
  } catch {}
}, 1200));
</script>`;
const places = {
  modes: [['Атриум', 'Коридор физики', 'Спортзал', 'Лестничный пролёт', 'Актовый зал'], ['Atrium', 'Physics corridor', 'Gym', 'Stairwell', 'Auditorium']],
  modesTitle: ['Места в школе', 'Places in the school'],
};
function namePlaces(preview) {
  let at = 0;
  preview = preview.replace(/^(\s+)modes: \[.+\],$/gm, (_, space) => space + 'modes: ' + JSON.stringify(places.modes[at++]) + ',');
  if (at !== 2) throw Error('Cannot locate the list of places');
  at = 0;
  preview = preview.replace(/^(\s+)modesTitle: ".+",$/gm, (_, space) => space + 'modesTitle: ' + JSON.stringify(places.modesTitle[at++]) + ',');
  at = 0;
  preview = preview.replace(/^(\s+)details: \[[\s\S]*?\n\s+\],$/gm, (_, space) => (at++, space + 'details: ["", "", "", "", ""],'));
  if (at !== 2) throw Error('Cannot locate the mode descriptions');
  return preview.replace(/(<button type="button" class="mode" data-mode="(\d)"[^>]*><span>)[^<]+/g,
    (_, start, index) => start + places.modes[0][index]).replace('aria-label="Режимы игры"', 'aria-label="Места в школе"')
    .replace('aria-label="Выбор режима"', 'aria-label="Осмотреться"').replace('<h1 class="title" aria-label="NIS Files">', '<h1 class="title" aria-label="Осмотреться">');
}
function insert(source, marker, fragment, before = true) {
  if (source.split(marker).length !== 2) throw new Error('Ambiguous Living School entry marker: ' + marker);
  return source.replace(marker, before ? fragment + marker : marker + fragment);
}
const pageTitle = '<title>NIS Files / Living School — Night Watch</title>';
const about = `<title>Осмотреться — NIS Files</title>
  <meta name="description" content="Осмотрись в пустой школе NIS Files: пять мест в 3D прямо в браузере, без загрузки всей игры.">
  <meta property="og:type" content="website">
  <meta property="og:title" content="Осмотреться — NIS Files">
  <meta property="og:description" content="Пустая школа после уроков в 3D: осмотрись, прежде чем зайти.">
  <meta property="og:image" content="https://nisfiles.vercel.app/og-image.jpg">
  <meta name="twitter:card" content="summary_large_image">`;
export function renderLivingLanding(preview) {
  if (preview.split(pageTitle).length !== 2) throw Error('Cannot locate the preview title');
  preview = namePlaces(preview.replace(pageTitle, about));
  const head = insert(insert(preview, '<head>', gamePaths, false), '</head>', style);
  const header = insert(head, '<header class="topbar">', roomLinks, false);
  const rail = insert(header, '<div class="action">', playLink, false);
  const actions = insert(rail, '<span>Осмотр от первого лица</span>', previewLabel)
    .replace('<button id="launch" ', '<button id="launch" aria-labelledby="preview-label" ');
  return insert(actions, '</body>', turnPhone + languageBridge + early);
}
export function splitLivingGeometry(landing) {
  const assets = new Map();
  let html = landing.replace(/(<script type="application\/octet-stream" id="living-geometry-\d+")>([A-Za-z0-9+/=]+)<\/script>/g,
    (_, tag, encoded) => {
      const bytes = Buffer.from(encoded, 'base64');
      const id = createHash('sha256').update(bytes).digest('hex').slice(0, 24);
      const path = 'living-geometry/mesh-' + id + '.bin';
      assets.set(path, bytes);
      return tag + ' data-src="/' + path + '"></script>';
    });
  if (assets.size !== 5) throw Error('Expected five original Living School geometry scenes');
  const embedded = `  const encoded = atob(node.textContent), bytes = new Uint8Array(encoded.length);
  for (let p2 = 0; p2 < encoded.length; ++p2) bytes[p2] = encoded.charCodeAt(p2);
  const raw = bytes.buffer;`;
  const external = `  const response = await fetch(node.dataset.src, {signal, priority: "low"});
  if (!response.ok) throw Error("Living School view unavailable: " + response.status);
  const raw = await response.arrayBuffer();`;
  if (html.split(embedded).length !== 2) throw Error('Cannot locate embedded geometry reader');
  html = html.replace(embedded, external);
  return {html, assets};
}

export async function buildLivingLanding({check = false} = {}) {
  const preview = await readFile(new URL('living-school.html', dist), 'utf8');
  const {html, assets} = splitLivingGeometry(renderLivingLanding(preview));
  if (!check) await mkdir(new URL('living-geometry/', dist), {recursive:true});
  for (const [path, bytes] of [['look.html', Buffer.from(html)], ...assets]) {
    const output = new URL(path, dist);
    if (check) {
      if (!(await readFile(output)).equals(bytes)) throw Error('Living School output is stale: ' + path);
    } else await writeFile(output, bytes);
  }
  // Both pages are generated, so this belongs here: unit tests run before the build.
  for (const page of ['look.html', 'room-305/online.html']) {
    const built = await readFile(new URL(page, dist), 'utf8');
    if (!built.includes(turnPhone) || !built.includes('<link rel="stylesheet" href="/turn-phone.css">')) {
      throw Error(page + ' does not ask an upright phone to turn');
    }
  }
  console.log('Verified the Look Around page and its original preview source.');
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await buildLivingLanding({check: process.argv.includes('--check')});
}
