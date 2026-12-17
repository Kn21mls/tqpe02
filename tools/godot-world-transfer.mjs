// Keep network progress independent of the game/render polling rate. The
// checked-in Godot glue is not edited; this hook is installed when packaging
// its Web release. Godot still authenticates each pack with its embedded pin.
export function createWorldPackTransfer(page, putFile, fetchFile = fetch, timeoutMs = 120000) {
  const directory = new URL('./', page);
  const maxPending = 96 * 1024 * 1024;
  const pending = new Set();
  let reserved = 0;

  return {
    start(input, size) {
      let url;
      try { url = new URL(input); } catch { return null; }
      const name = url.pathname.slice(directory.pathname.length);
      if (url.origin !== directory.origin || url.username || url.password || url.hash ||
          !url.pathname.startsWith(directory.pathname) ||
          !/^rc07-(shared|solo)-[a-f0-9]{64}\.pck$/.test(name) ||
          (url.search && !/^\?retry=\d+$/.test(url.search)) ||
          !Number.isInteger(size) || size <= 0 || size > maxPending - reserved ||
          pending.has(name)) return null;

      const controller = new AbortController();
      const {signal} = controller;
      const transfer = {
        received: 0,
        state: 'pending',
        cancel() {
          if (transfer.state === 'pending') controller.abort();
        },
      };
      reserved += size;
      pending.add(name);
      const timeout = setTimeout(() => controller.abort(), timeoutMs);

      (async () => {
        let reader, ended = false;
        try {
          const response = await fetchFile(url.href, {signal, redirect:'error', credentials:'same-origin'});
          if (signal.aborted || response.status !== 200 || response.redirected || !response.body)
            throw new Error('School pack unavailable');
          reader = response.body.getReader();
          const bytes = new Uint8Array(size);
          for (;;) {
            const {value, done} = await reader.read();
            if (signal.aborted) throw new Error('School pack cancelled');
            if (done) { ended = true; break; }
            const offset = transfer.received;
            if (value.byteLength > size - offset) throw new Error('Oversized school pack');
            bytes.set(value, offset);
            transfer.received += value.byteLength;
          }
          if (transfer.received !== size) throw new Error('Incomplete school pack');
          putFile('/tmp/' + name, bytes);
          transfer.state = 'ready';
        } catch {
          transfer.state = signal.aborted ? 'cancelled' : 'failed';
        } finally {
          // A broken body or size mismatch must not keep pulling data.
          if (reader) {
            if (!ended) void reader.cancel().catch(() => {});
            reader.releaseLock();
          }
          clearTimeout(timeout);
          pending.delete(name);
          reserved -= size;
        }
      })();
      return transfer;
    },
  };
}

export function patchGodotWorldTransfer(js) {
  const anchor = 'Module["copyToFS"]=GodotFS.copy_to_fs;';
  const marker = '/* NIS browser school transfer */';
  // MEMFS can own this exact-size JS buffer rather than growing and copying
  // a second virtual file. Only an internal content-addressed /tmp path gets
  // here, and no virtual file is created before the body has been completed.
  const hook = marker + 'if(typeof window==="object"&&typeof ReadableStream==="function")' +
    'window.nisWorldPackTransfer=(' + createWorldPackTransfer.toString() + ')' +
    '(location.href,(path,bytes)=>FS.writeFile(path,bytes,{canOwn:true}));';
  if (js.includes(anchor + hook)) return js;
  if (js.includes(marker) || js.split(anchor).length !== 2)
    throw new Error('Check Godot MEMFS export hook after updating the engine');
  return js.replace(anchor, () => anchor + hook);
}
