// Godot Web 4.8 consumes one browser packet per polling opportunity. Keep the
// engine export pristine: apply this adapter only to the deploy/local test copy.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { patchGodotWorldTransfer } from './godot-world-transfer.mjs';
import { patchGodotStartup } from './godot-startup-guard.mjs';

export function isSchoolPack(response, origin) {
  if (!response.body || response.status !== 200 || response.redirected || !response.url) return false;
  let url;
  try { url = new URL(response.url); } catch { return false; }
  return url.origin === origin &&
    /^\/godot\/rc07-(shared|solo)-[a-f0-9]{64}\.pck$/.test(url.pathname) &&
    (!url.search || /^\?retry=\d+$/.test(url.search));
}

// Match web_world.gd's download_chunk_size. No full-response buffering, no
// second request, and no second chunk in GodotFetch's single-packet queue.
export function schoolPackReader(source) {
  const size = 1024 * 1024;
  let pending, ended = false;
  return {
    async read() {
      let block, used = 0;
      while (!ended && used < size) {
        if (!pending) {
          const packet = await source.read();
          if (ended) return { done: true }; // cancelled while awaiting a read
          if (packet.done) { ended = true; break; }
          pending = packet.value;
        }
        const length = Math.min(pending.length, size - used);
        const part = pending.subarray(0, length);
        pending = length < pending.length ? pending.subarray(length) : undefined;
        if (length === size) return { value: part, done: false };
        block ??= new Uint8Array(size);
        block.set(part, used);
        used += length;
      }
      return used ? { value: block.subarray(0, used), done: false } : { done: true };
    },
    cancel() {
      ended = true;
      pending = undefined;
      return source.cancel();
    },
  };
}

export function patchGodotLoader(js) {
  const marker = '/* NIS school pack streaming */';
  const helpers = [marker, isSchoolPack, schoolPackReader, ''].join('\n');
  if (js.includes(helpers)) return js;
  if (js.includes(marker)) throw new Error('Restore the original Godot export before updating the reader');
  const start = js.indexOf('var GodotFetch={');
  const end = js.indexOf('function _godot_js_fetch_create(', start);
  if (start < 0 || end < 0) throw new Error('Unsupported Godot web loader');
  let adapter = js.slice(start, end);
  const replace = (before, after) => {
    if (adapter.split(before).length !== 2) throw new Error('Check GodotFetch after engine update: ' + before);
    adapter = adapter.replace(before, () => after);
  };
  replace('obj.reader=response.body?.getReader();',
    'obj.reader=response.body?.getReader();' +
    'if(isSchoolPack(response,location.origin)){obj.reader=obj.nisReader=schoolPackReader(obj.reader)}');
  replace('IDHandler.remove(id);',
    'IDHandler.remove(id);if(obj.nisReader){obj.nisReader.cancel().catch(()=>{});return}');
  replace('response.abort()', 'if(isSchoolPack(response,location.origin))return response.body.cancel();response.abort()');
  return js.slice(0, start) + helpers + adapter + js.slice(end);
}

// The current shell starts the engine immediately. Ask for the same WASM
// while parsing the shell, without front-loading the world or menu pack.
export function patchGodotShell(html) {
  const title = '<title>NIS Files</title>';
  const script = '<script src="index.js"></script>';
  const headEnd = html.indexOf('</head>');
  if (headEnd < 0 || !html.includes(script) || html.split(title).length !== 2 ||
      html.indexOf(title) > headEnd ||
      /<link\b[^>]*\bhref\s*=\s*["'](?:\.\/)?index\.wasm(?:[?#][^"']*)?["']/i.test(html)) return html;
  const early = '<link rel="preload" href="index.wasm" as="fetch" crossorigin fetchpriority="low">';
  return html.replace(title, title + '\n' + early);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [target, transform] of [
    ['dist/godot/index.js', js => patchGodotStartup(patchGodotWorldTransfer(patchGodotLoader(js)))],
    ['dist/godot/index.html', patchGodotShell],
  ]) {
    const original = readFileSync(target, 'utf8');
    const adapted = transform(original);
    if (adapted !== original) writeFileSync(target, adapted);
  }
}
