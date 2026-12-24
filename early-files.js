// The first files of Free Play or of a Hunt, quietly, into the browser cache: the
// scripts six at a time, as each costs a trip to the server and little more, then
// the large files one by one.
// `stop` is asked before each one, so a page can give the network back.
let leaving = false, current = null, small = null;
export async function receiveEarlyFiles(stop = () => false, mode = 'free') {
  if (navigator.connection?.saveData) return;
  const all = await (await fetch('/room-305/early' + (mode === 'hunt' ? '-hunt' : '') + '.json')).json();
  const scripts = all.filter(url => url.endsWith('.js')), large = all.filter(url => !url.endsWith('.js'));
  const rest = () => leaving || stop();
  small = Promise.all(Array.from({length: 6}, async () => {
    while (scripts.length && !rest()) await (await fetch(scripts.shift(), {priority: 'low'})).arrayBuffer();
  }));
  try { await small; } finally { small = null; }
  while (large.length && !rest()) await receive(large.shift());
}
async function receive(url) {
  const response = await fetch(url, {priority: 'low'});
  const file = {total: Number(response.headers.get('content-length')), has: 0, since: performance.now()};
  // An encoded body is longer than its header says; those files are small anyway.
  if (response.headers.get('content-encoding')) file.total = 0;
  current = file;
  file.done = (async () => {
    const reader = response.body.getReader();
    for (;;) {
      const {done, value} = await reader.read();
      if (done) return;
      file.has += value.length;
    }
  })();
  try { await file.done; } finally { if (current === file) current = null; }
}

// A browser throws away half a file when the page changes, and the game would
// fetch it again from its first byte. Seconds worth staying for the rest of it;
// 0 when leaving at once is quicker.
export function worthStaying({total, has, elapsed}) {
  if (!(total > has) || !(has > 0)) return 0;
  const speed = has / Math.max(.001, elapsed), left = (total - has) / speed, lost = has / speed;
  // The next page has about a second of its own work before it asks for the file.
  return left <= 6 && lost > Math.min(left, 1) ? left : 0;
}
// Resolves when the page may go to the game: at once in most cases.
export function readyToLeave() {
  leaving = true;
  const within = (work, seconds) => Promise.race([work.catch(() => {}), new Promise(resolve => setTimeout(resolve, 1000 * seconds))]);
  // The game asks for the scripts first of all: let those on their way land.
  if (small) return within(small, 1.5);
  const file = current, stay = file ? worthStaying({...file, elapsed: (performance.now() - file.since) / 1000}) : 0;
  if (!stay) return null;
  return within(file.done, stay * 1.5 + .5);
}
// Back from the game with the browser's own button: the page is alive again.
globalThis.addEventListener?.('pageshow', event => { if (event.persisted) leaving = false; });
