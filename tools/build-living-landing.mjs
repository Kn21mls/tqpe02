import {readFile, writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const dist = new URL('../dist/', import.meta.url);
const gamePaths = String.raw`<script>
(() => {
  const {search, hash} = location;
  const params = new URLSearchParams(search);
  if (params.has('room') || params.has('play-mode') ||
    ['#play', '#solo', '#hunt', '#reports', '#multiplayer'].includes(hash)) {
    location.replace('/index.html' + search + hash);
  }
})();
</script>`;
const style = `<style>
#enter-game,#open-rooms,#open-room305{display:inline-flex;min-width:5.4rem;min-height:44px;align-items:center;justify-content:center;
  padding:0 .75rem;background:var(--paper,#ecd1ad);color:#131913;border:1px solid currentColor;
  text-decoration:none;font:700 clamp(14px,1.2vw,19px)/1 var(--px,monospace);letter-spacing:.04em;text-transform:uppercase}
:is(#open-rooms,#open-room305){min-width:auto;background:#111817;color:#e6d4af}
#enter-game:hover,#enter-game:focus-visible,:is(#open-rooms,#open-room305):hover,:is(#open-rooms,#open-room305):focus-visible{background:#fff0cc;color:#131913}
:is(#enter-game,#open-rooms,#open-room305):focus-visible{outline:2px solid #fff0cc;outline-offset:3px}
:is(#enter-game,#open-rooms,#open-room305) [lang=en],html[lang=en] :is(#enter-game,#open-rooms,#open-room305) [lang=ru]{display:none}
html[lang=en] :is(#enter-game,#open-rooms,#open-room305) [lang=en]{display:inline}
body[data-view=menu][data-loading=true] .topbar{opacity:1;visibility:visible;z-index:10}
body[data-view=menu][data-loading=true] .topbar button{display:none}
@media(max-width:420px){#enter-game,#open-rooms,#open-room305{min-width:44px;padding-inline:.34rem;font-size:13px}
  .topbar{inset-inline-end:max(8px,env(safe-area-inset-right));max-width:calc(100vw - 16px)}
  .topbar .controls{flex-wrap:wrap;justify-content:flex-end}
}
@media(max-width:350px){.topbar #fullscreen{display:none}}
</style>`;
const playLink = `<a id="enter-game" href="/room-305/index.html#solo"><span lang="ru">Играть</span><span lang="en">Play</span></a><a id="open-room305" href="/room-305/index.html#solo"><span lang="ru">Каб. 305</span><span lang="en">Room 305</span></a><a id="open-rooms" href="/index.html?entry=join"><span lang="ru">Комнаты</span><span lang="en">Rooms</span></a>`;
const bind = String.raw`<script>
(() => {
  const link = document.getElementById('enter-game');
  const stream = new URLSearchParams(location.search).get('mapStream') === '1' ? '?mapStream=1' : '';
  const modes = ['free', 'hunt', 'chaos', 'seek', 'operators'];
  const sync = () => {
    const mode = modes[Number(document.body.dataset.mode)] || 'free';
    link.href = mode === 'free' ? '/room-305/index.html' + stream + '#solo' : '/index.html?play-mode=' + mode + '#play';
    document.getElementById('open-room305').href = '/room-305/index.html' + stream + '#solo';
    const rooms = document.getElementById('open-rooms');
    rooms.href = '/index.html?entry=join' + (mode === 'free' ? '' : '&play-mode=' + mode);
  };
  new MutationObserver(sync).observe(document.body, {attributes: true, attributeFilter: ['data-mode']});
  sync();
})();
</script>`;
function insert(source, marker, fragment, before = true) {
  if (source.split(marker).length !== 2) throw new Error('Ambiguous Living School entry marker: ' + marker);
  return source.replace(marker, before ? fragment + marker : marker + fragment);
}
export function renderLivingLanding(preview) {
  const head = insert(insert(preview, '<head>', gamePaths, false), '</head>', style);
  return insert(insert(head, '<div class="controls" role="group" aria-label="Настройки просмотра">', playLink, false), '</body>', bind);
}
async function main() {
  const output = new URL('welcome.html', dist);
  const bytes = renderLivingLanding(await readFile(new URL('living-school.html', dist), 'utf8'));
  if (process.argv.includes('--check')) {
    if ((await readFile(output, 'utf8')) !== bytes) throw new Error('Living School landing output is stale');
  } else {
    await writeFile(output, bytes);
  }
  console.log('Verified Living School entry and its original preview source.');
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();
