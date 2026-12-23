// Each immutable release asset has small, independently retryable pieces.
export const partBytes = 768_000;

// The host compresses text only, so binary pieces also ship a gzip copy.
export const canUnzip = typeof DecompressionStream === 'function';
export async function unzip(data) {
  // A host may already have unpacked the file in transit.
  if (data[0] !== 0x1f || data[1] !== 0x8b) return data;
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const pause = (ms, signal) => new Promise(resolve => {
  const timer = setTimeout(done, ms);
  function done() { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); }
  signal?.addEventListener('abort', done, {once:true});
});

// One file over an unreliable line: continue from the last received byte, wait
// a little longer after every fruitless try, and give up only without progress.
export async function download(url, {signal, priority, cache = 'default', report = () => {}, tries = 5, wait = 500} = {}) {
  let chunks = [], received = 0, total = 0, fruitless = 0;
  for (;;) {
    signal?.throwIfAborted();
    const before = received, request = new AbortController(), stop = () => request.abort();
    let timer;
    const alive = () => { clearTimeout(timer); timer = setTimeout(stop, 35_000); };
    signal?.addEventListener('abort', stop, {once:true});
    alive();
    try {
      const response = await fetch(url, {signal:request.signal, priority, cache, redirect:'error',
        headers:received ? {Range:'bytes=' + received + '-'} : undefined});
      if (response.status === 206) {
        const range = /^bytes (\d+)-\d+\/(\d+)$/.exec(response.headers.get('Content-Range') ?? '');
        if (Number(range?.[1]) !== received || !received) throw Error('Unexpected asset range');
        total = Number(range[2]);
      } else if (response.ok) {
        chunks = [];
        received = 0;
        total = response.headers.get('Content-Encoding') ? 0 : Number(response.headers.get('Content-Length')) || 0;
      } else {
        throw Object.assign(Error('HTTP ' + response.status + ' for ' + url), {status:response.status});
      }
      const reader = response.body.getReader();
      for (;;) {
        const {value, done} = await reader.read();
        if (done) break;
        alive();
        chunks.push(value);
        received += value.length;
        report(received, total);
      }
      if (total && received !== total) throw Error('Incomplete asset ' + url);
      const data = new Uint8Array(received);
      let at = 0;
      for (const chunk of chunks) { data.set(chunk, at); at += chunk.length; }
      return data;
    } catch (error) {
      signal?.throwIfAborted();
      if ([400, 401, 403, 404, 410].includes(error.status)) throw error;
      fruitless = received > before ? 0 : fruitless + 1;
      if (fruitless >= tries) throw error;
      await pause(wait * 2 ** fruitless, signal);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      stop();
    }
  }
}

// A model file with an optional gzip copy beside it.
export async function loadModel(loader, url) {
  if (canUnzip) {
    try {
      const data = await unzip(await download(url + '.gz', {tries:2}));
      return await loader.parseAsync(data.buffer, url.slice(0, url.lastIndexOf('/') + 1));
    } catch {} // The original file remains the source of truth.
  }
  return loader.loadAsync(url);
}

export async function readParts(url, bytes, report = () => {}, {gzip = false} = {}) {
  const buffer = new Uint8Array(bytes);
  const parts = Math.ceil(bytes / partBytes);
  let next = 0;
  // Pieces arrive side by side, so each keeps its own count.
  const arrived = new Array(parts).fill(0);
  const note = (index, count) => {
    arrived[index] = count;
    report(arrived.reduce((sum, value) => sum + value, 0) / bytes);
  };
  async function worker() {
    while (next < parts) {
      const index = next++;
      const offset = index * partBytes;
      const length = Math.min(partBytes, bytes - offset);
      if (gzip && canUnzip) {
        try {
          const packed = await download(url + '.part' + index + '.gz', {report(received, total) {
            if (total) note(index, length * Math.min(1, received / total));
          }});
          const data = await unzip(packed);
          if (data.length !== length) throw Error('Unexpected asset size');
          buffer.set(data, offset);
          note(index, length);
          continue;
        } catch {
          note(index, 0); // The plain pieces remain the source of truth.
        }
      }
      let received = 0, failures = 0, attempts = 0;
      while (received < length) {
        if (++attempts > 8) throw Error('Too many interruptions while loading ' + url);

        const before = received;
        const controller = new AbortController();
        const timeout = () => setTimeout(() => controller.abort(), 35_000);
        let timer = timeout();
        try {
          const headers = received ? {Range:'bytes=' + received + '-'} : undefined;
          const response = await fetch(url + '.part' + index, {signal:controller.signal,headers});
          if (response.status === 200 && received) {
            // A host without range support sends the whole piece again.
            received = 0;
          } else if (response.status === 206) {
            const expected = 'bytes ' + received + '-' + (length-1) + '/' + length;
            if (response.headers.get('Content-Range') !== expected) throw Error('Unexpected asset range');
          } else if (!response.ok) throw Error('HTTP ' + response.status);
          const reader = response.body.getReader();
          for (;;) {
            const {value, done} = await reader.read();
            if (done) break;
            clearTimeout(timer);
            timer = timeout();
            if (received + value.length > length) throw Error('Oversized asset piece');
            buffer.set(value, offset + received);
            received += value.length;
            note(index, received);
          }
          if (received !== length) throw Error('Incomplete asset piece');
        } catch (error) {
          if (received > before) failures = 0;
          else if (++failures >= 3) throw Error('Could not load ' + url + ' part ' + index,{cause:error});
        } finally {
          clearTimeout(timer);
          controller.abort();
        }
      }
    }
  }
  await Promise.all(Array.from({length:Math.min(3,parts)},worker));
  return buffer;
}
