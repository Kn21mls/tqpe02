import {soloLight} from './school-map.js';
import {canUnzip, download, partBytes, unzip} from './rc07-transfer.js';

// The core is the entire gameplay mesh, with small native-source previews.
// These are texture receivers in world metres, not collision/visibility cells.
// Include adjacent floors and the farthest sampled atrium sightline (~19 m).
const spawnRadius = 20;
const detailRadius = 20;
// Pin the entire receiver table, including lighting, not just the GLB hash:
// an omitted image or a forged far-away bound must never pass as ready.
const rc07Source = 'dd9b24c8d628e0aac8775b1f3d6ed13881e957d46869c39babedc2abccd8f5da';
const rc07Index = 'a8a621e0f44f1bb8e51ed78e8a7fa866f5f2a46ad017f65d7b4d43017ea56269';
const soloSource = 'e882bb31e690fcdca8b174a3c1261b044cf476b5ca018541b3010e917eabb117';
const soloIndex = 'c50350eb4505ba2a724db6864ac6618ae0419c82881dd6b019a628915d8cd1ce';
export const schoolStreamIndex = hash => hash === soloSource ? soloIndex : hash === rc07Source ? rc07Index : null;
export const lightFiles = hash => {
  const folder = hash === soloSource ? soloLight : '';
  return ['school-field-' + hash.slice(0,16) + '-r2.bin',
    ...['floor-light-f1.png','floor-light-f2.png','floor-light-f3.png','floor-irradiance.json','night-panels.png'].map(file => folder + file)];
};
const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const formats = {'image/png':'png', 'image/jpeg':'jpg', 'image/webp':'webp'};

function check(ok) {
  if (!ok) throw Error('Invalid school streaming manifest');
}
export function validateStreamingPlan(map, manifest) {
  const {geometry,version} = map;
  check(validHash(geometry.sha256) && validHash(version) && Number.isSafeInteger(geometry.bytes)
    && geometry.bytes > 0 && geometry.bytes <= 32_000_000);
  check(manifest?.schemaVersion === 1 && manifest.mapVersion === version &&
    manifest.geometrySha256 === geometry.sha256 && manifest.sourceBytes === geometry.bytes);
  const {core,chunks,lighting} = manifest;
  const pin = geometry.sha256.slice(0,16);
  const folder = 'maps/stream-' + pin + '/';
  const valid = item => item && validHash(item.sha256) && Number.isSafeInteger(item.bytes)
    && item.bytes > 0 && item.bytes <= geometry.bytes;
  check(valid(core) && core.url === folder + 'core-' + core.sha256.slice(0,24) + '.glb');
  check(Array.isArray(core.parts) && core.parts.length === Math.ceil(core.bytes / partBytes));
  core.parts.forEach((part,i) => {
    check(valid(part) && part.url === core.url + '.part' + i &&
      part.bytes === Math.min(partBytes, core.bytes - i*partBytes));
  });
  const lightAssets = new Set(lightFiles(geometry.sha256));
  check(Array.isArray(lighting));
  for (const light of lighting) check(valid(light) && lightAssets.delete(light.url));
  check(!lightAssets.size);
  const ids = new Set(), digests = new Set();
  let total = core.bytes;
  check(Array.isArray(chunks) && chunks.length > 0 && chunks.length <= 256);
  for (const chunk of chunks) {
    check(valid(chunk) && Object.hasOwn(formats,chunk.mimeType) && !digests.has(chunk.sha256)
      && chunk.url === folder + 'image-' + chunk.sha256.slice(0,24) + '.' + formats[chunk.mimeType]);
    digests.add(chunk.sha256);
    total += chunk.bytes;
    check(Array.isArray(chunk.images) && chunk.images.length > 0);
    for (const id of chunk.images) {
      check(Number.isInteger(id) && id >= 0 && id < 256 && !ids.has(id));
      ids.add(id);
    }
    check(Array.isArray(chunk.bounds) && chunk.bounds.length > 0);
    for (const box of chunk.bounds) {
      check(Array.isArray(box) && box.length === 6 && box.every(Number.isFinite)
        && box[0] <= box[3] && box[1] <= box[4] && box[2] <= box[5]);
    }
  }
  check(total <= geometry.bytes * 1.25);
  return manifest;
}

function distance(chunk, point) {
  const x = point.x ?? point[0], z = point.z ?? point[2];
  if (!Number.isFinite(x) || !Number.isFinite(z)) throw Error('Invalid streaming position');
  let min = Infinity;
  for (const box of chunk.bounds) {
    const dx = Math.max(0, box[0] - x, x - box[3]);
    const dz = Math.max(0, box[2] - z, z - box[5]);
    min = Math.min(min, dx*dx + dz*dz);
  }
  return min;
}

// A small real-motion lookahead (not camera aim) prioritizes the next area
// without downloading distant floors/tile art while an avatar stands still.
function nearbyDetail(pending, unavailable, point, velocity) {
  const dx = velocity?.x ?? 0, dz = velocity?.z ?? velocity?.y ?? 0;
  const scale = Math.min(1.4, 5 / (Math.hypot(dx, dz) || 1));
  const ahead = {x:point.x + dx * scale, z:point.z + dz * scale};
  let best, score = Infinity;
  for (const chunk of pending) {
    if (unavailable.has(chunk)) continue;
    const here = distance(chunk, point), forward = distance(chunk, ahead);
    if (Math.min(here, forward) > detailRadius ** 2) continue;
    const rank = Math.min(here, forward + 9);
    if (rank < score) { best = chunk; score = rank; }
  }
  return best;
}

function cancelled(signal) {
  if (signal?.aborted) throw new DOMException('Loading cancelled','AbortError');
}

// Scope the timer to a single request, including response-body consumption.
async function request(url, signal, options, read) {
  cancelled(signal);
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal?.addEventListener('abort',stop,{once:true});
  let timer;
  function activity() {
    clearTimeout(timer);
    timer = setTimeout(stop,35_000);
  }
  activity();
  try {
    const response = await fetch(url, {...options, signal:controller.signal, redirect:'error'});
    return await read(response,activity);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort',stop);
    stop();
  }
}

async function verify(bytes, sha256) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(digest,b => b.toString(16).padStart(2,'0')).join('');
  if (hex !== sha256) throw Error('School asset hash mismatch');
}

// Resume only a validated byte range. A server may ignore Range; then
// replace rather than append. Never fetch the legacy GLB after starting.
async function readAsset(asset, signal, priority, progress = () => {}, gzip = false) {
  if (gzip) {
    try {
      const packed = await download(asset.url + '.gz', {signal, priority, report(received, total) {
        if (total) progress(Math.floor(asset.bytes * Math.min(1, received / total)));
      }});
      const data = await unzip(packed);
      if (data.length !== asset.bytes) throw Error('Unexpected school asset size');
      await verify(data, asset.sha256);
      progress(asset.bytes);
      return data;
    } catch {
      cancelled(signal);
      progress(0); // The plain copy below remains the source of truth.
    }
  }
  const data = new Uint8Array(asset.bytes);
  let offset = 0;
  for (let attempt=0; ;attempt++) {
    const headers = offset ? {Range:'bytes=' + offset + '-'} : undefined;
    try {
      await request(asset.url, signal, {headers,priority,cache:attempt ? 'reload' : 'default'}, async (response, activity) => {
        if (response.status === 200) offset = 0;
        else if (response.status !== 206 || response.headers.get('Content-Range') !==
          'bytes ' + offset + '-' + (asset.bytes-1) + '/' + asset.bytes) throw Error('Invalid asset response');
        const reader = response.body.getReader();
        while (true) {
          const {value,done} = await reader.read();
          if (done) break;
          activity();
          if (offset + value.length > asset.bytes) throw Error('Oversized school asset');
          data.set(value,offset);
          offset += value.length;
          progress(offset);
        }
        if (offset !== asset.bytes) throw Error('Incomplete school asset');
      });
      await verify(data,asset.sha256);
      break;
    } catch (error) {
      cancelled(signal);
      if (attempt >= 2) throw error;
      // A completed but corrupt response may have come from the HTTP cache.
      if (offset === asset.bytes) offset = 0;
    }
  }
  cancelled(signal);
  return data;
}

async function readCore(core, signal, report, concurrency = 3, gzip = false) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal?.addEventListener('abort',stop,{once:true});
  const bytes = new Uint8Array(core.bytes);
  let loaded = 0, next = 0;
  async function worker() {
    while (next < core.parts.length) {
      const i = next++;
      let seen = 0;
      const data = await readAsset(core.parts[i],controller.signal,'high',offset => {
        loaded += offset - seen;
        seen = offset;
        report(loaded/core.bytes);
      }, gzip);
      bytes.set(data,i*partBytes);
    }
  }
  try {
    cancelled(signal);
    await Promise.all(Array.from({length:Math.min(concurrency,core.parts.length)},worker));
    await verify(bytes,core.sha256);
    cancelled(signal);
    return bytes.buffer;
  } finally {
    signal?.removeEventListener('abort',stop);
    stop();
  }
}

export async function createStreamingPlan(map, spawn, {signal,report = () => {}, prepareGeometry, concurrency = 3} = {}) {
  if (!globalThis.crypto?.subtle) throw Error('Secure context required for streaming');
  check(validHash(map.geometry.sha256));
  const url = 'maps/stream-v1-' + map.geometry.sha256.slice(0,16) + '.json';
  const manifest = await request(url,signal,{cache:'no-cache'}, async response => {
    if (response.status === 404) throw Object.assign(Error('Streaming manifest unavailable'),{code:'STREAM_UNAVAILABLE'});
    if (!response.ok) throw Error('Streaming manifest request failed: ' + response.status);
    const bytes = await response.arrayBuffer();
    check(bytes.byteLength <= 1_000_000);
    const pin = schoolStreamIndex(map.geometry.sha256);
    if (pin) await verify(bytes,pin);
    return validateStreamingPlan(map,JSON.parse(new TextDecoder().decode(bytes)));
  });
  // An optional, independently pinned visual split consumes the same V1
  // lighting, image slots, transport and abort semantics. Resolve it before
  // any model is decoded or published: a release can never mix two scenes.
  let core;
  if (prepareGeometry) {
    try {
      core = await prepareGeometry({map,manifest,signal,report,request,verify,readCore,readAsset});
    } catch (error) {
      cancelled(signal);
      console.warn('Visual split unavailable; using the original school core', error);
    }
  }
  core ??= await readCore(manifest.core,signal,report,concurrency,canUnzip && Boolean(schoolStreamIndex(map.geometry.sha256)));
  const pending = new Set(manifest.chunks), unavailable = new Set();
  let controller, disposed = false;
  function stop() {
    controller?.abort();
    controller = null;
  }
  async function preload(apply, point) {
    stop();
    if (disposed) throw Error('Streaming plan disposed');
    const job = controller = new AbortController();
    const {signal} = job;
    const queue = point === '*' ? [...pending] : [...pending]
      .filter(chunk => distance(chunk, point) <= spawnRadius ** 2)
      .sort((a,b) => distance(a,point) - distance(b,point));
    // Limited read-ahead; only one decoder/upload callback in flight at a time.
    let tail = Promise.resolve();
    async function worker() {
      while (queue.length) {
        cancelled(signal);
        const chunk = queue.shift();
        const data = await readAsset(chunk, signal, 'high');
        const task = tail.then(async () => {
          cancelled(signal);
          await apply(chunk, data.buffer, signal);
          cancelled(signal);
          pending.delete(chunk);
        });
        tail = task.catch(() => {});
        await task;
      }
    }
    try {
      await Promise.all(Array.from({length:Math.min(3,queue.length)},worker));
    } finally {
      if (controller === job) stop();
    }
  }
  return {
    core, manifest, stop,
    pending: () => pending.size,
    preload(apply, target = spawn ?? map.defaultSpawnId) {
      const entry = typeof target === 'string' ? map.spawns.find(item => item.id === target) : target;
      if (target !== '*' && !entry?.position) throw Error('Unknown streaming spawn');
      return preload(apply, target === '*' ? '*' : entry.position);
    },
    resetDetailFailures() { unavailable.clear(); },
    async replenish(apply, point, velocity, onError = console.warn) {
      if (disposed || controller) return false;
      const chunk = nearbyDetail(pending, unavailable, point, velocity);
      if (!chunk) return false;
      const job = controller = new AbortController();
      try {
        const data = await readAsset(chunk, job.signal, 'low');
        await apply(chunk, data.buffer, job.signal);
        cancelled(job.signal);
        pending.delete(chunk);
        return true;
      } catch (error) {
        if (!job.signal.aborted && error.name !== 'AbortError') {
          unavailable.add(chunk); // Keep its authored mip until the next entry.
          onError(error, chunk);
        }
        return false;
      } finally {
        if (controller === job) stop();
      }
    },
    dispose() {
      stop();
      disposed = true;
      this.core = null;
      pending.clear();
      unavailable.clear();
    },
  };
}
