// The first files of Free Play or of a Hunt, one at a time and quietly, into the
// browser cache.
// `stop` is asked before each one, so a page can give the network back.
export async function receiveEarlyFiles(stop = () => false, mode = 'free') {
  if (navigator.connection?.saveData) return;
  for (const url of await (await fetch('/room-305/early' + (mode === 'hunt' ? '-hunt' : '') + '.json')).json()) {
    if (stop()) return;
    await (await fetch(url, {priority: 'low'})).arrayBuffer();
  }
}
