// Limit only the two stock Web boot requests, not map packs, sockets, or
// fetches elsewhere. Keep the playable runtime bytes and normal streaming.
export async function prepareGodotStartup(file, expectedSize, { idleMs = 25000, maxMs = 180000 } = {}, fetchFile = fetch) {
  const controller = new AbortController();
  let state = 'pending', fault, source, observed = 0;
  let idleTimer, deadline;
  let completed, failed;
  const failure = new Promise((resolve, reject) => { completed = resolve; failed = reject; });
  // Once response headers arrive Engine.init may already be waiting on the
  // browser compiler. Keep a separate failure notification until EOF.
  void failure.catch(() => {});
  function stop(error) {
    if (state !== 'pending') return;
    clearTimeout(idleTimer);
    clearTimeout(deadline);
    if (!error) {
      state = 'done';
      completed();
      return;
    }
    state = 'failed';
    fault = error;
    failed(error);
    controller.abort(error);
    if (source) void source.cancel(error).catch(() => {});
  }
  const watch = promise => Promise.race([promise, failure]);
  const startupError = (name, message) => {
    const error = new Error(message);
    error.name = name;
    return error;
  };
  const badAsset = message => startupError('NISStartupInvalidAsset', message);
  const timeout = () => stop(startupError('NISStartupTimeout', 'Godot startup response timed out: ' + file));
  const progress = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(timeout, idleMs);
  };
  deadline = setTimeout(timeout, maxMs);
  progress();
  try {
    const response = await watch(fetchFile(file, {
      signal:controller.signal, redirect:'error', credentials:'same-origin',
    }));
    if (!response.ok) throw startupError('NISStartupUnavailable', 'Could not load Godot startup file: ' + file);
    if (!response.body) throw badAsset('Missing Godot startup body: ' + file);
    progress();
    source = response.body.getReader();
    const sized = Number.isSafeInteger(expectedSize) && expectedSize > 0;

    async function read() {
      if (state === 'done') return {done:true};
      if (state === 'failed') throw fault;
      try {
        const packet = await watch(source.read());
        if (packet.done) {
          if (sized && observed !== expectedSize) throw badAsset('Incomplete Godot startup file: ' + file);
          stop();
        } else {
          observed += packet.value.byteLength;
          if (sized && observed > expectedSize) throw badAsset('Oversized Godot startup file: ' + file);
          if (packet.value.byteLength) progress();
        }
        return packet;
      } catch (error) {
        stop(error);
        throw error;
      }
    }

    const prefix = [];
    if (file === 'index.wasm') {
      // Fail before handing malformed input to instantiateStreaming.
      // Chromium can wait on the compilation callback when the header is bad.
      const signature = [0, 97, 115, 109, 1, 0, 0, 0];
      let at = 0;
      while (at < signature.length) {
        const packet = await read();
        if (packet.done) throw badAsset('Incomplete WebAssembly header');
        const {value} = packet;
        for (let i = 0; i < value.length && at < signature.length; i++) {
          if (value[i] !== signature[at++]) throw badAsset('Invalid WebAssembly header');
        }
        if (value.length) prefix.push(value);
      }
    }
    const reader = {
      read() {
        return prefix.length ? Promise.resolve({value:prefix.shift(),done:false}) : read();
      },
    };
    return {response, reader, failure};
  } catch (error) {
    stop(error);
    throw error;
  }
}

export function patchGodotStartup(input, ms = {idleMs:25000, maxMs:180000}) {
  if (!Number.isSafeInteger(ms.idleMs) || !Number.isSafeInteger(ms.maxMs) ||
      ms.idleMs <= 0 || ms.maxMs < ms.idleMs) throw new Error('Invalid Godot startup deadline');
  const marker = '/* NIS bounded Web startup */';
  const setup = marker + '\nconst nisStartupFailures = new WeakMap();\n' +
    prepareGodotStartup.toString() + '\nconst nisBootLimits=' +
    JSON.stringify({idleMs:ms.idleMs,maxMs:ms.maxMs}) + ';\n\n';
  if (input.includes(setup)) return input;
  if (input.includes(marker)) throw new Error('Restore pristine Godot JS before changing startup deadlines');
  let js = input;
  const change = (before, after) => {
    if (js.split(before).length !== 2) throw new Error('Check startup hooks after updating Godot Web');
    js = js.replace(before, () => after);
  };
  change('const Preloader = /** @constructor */', setup + 'const Preloader = /** @constructor */');
  change(
    'function getTrackedResponse(response, load_status) {',
    'function getTrackedResponse(response, load_status, checked = null) {',
  );
  change(
    '\t\tconst reader = response.body.getReader();\n\t\treturn new Response(new ReadableStream({',
    '\t\tconst reader = checked || response.body.getReader();\n\t\treturn new Response(new ReadableStream({',
  );
  change(
    '\t\t\t\tonloadprogress(reader, controller).then(function () {\n\t\t\t\t\tcontroller.close();\n\t\t\t\t});',
    '\t\t\t\tonloadprogress(reader, controller).then(function () {\n\t\t\t\t\tcontroller.close();\n' +
    '\t\t\t\t}, function (error) {\n\t\t\t\t\tload_status.done = true;\n\t\t\t\t\tcontroller.error(error);\n\t\t\t\t});',
  );
  change(
    '\t\treturn fetch(file).then(function (response) {',
    '\t\tconst boot = file === "index.wasm" || file === "index.pck";\n' +
    '\t\tconst request = boot ? prepareGodotStartup(file,fileSize,nisBootLimits) : fetch(file).then(response => ({response}));\n' +
    '\t\treturn request.then(function ({response, reader, failure}) {',
  );
  change(
    'const tr = getTrackedResponse(response, tracker[file]);',
    'const tr = getTrackedResponse(response, tracker[file], reader);\n' +
    '\t\t\tif (raw && failure) nisStartupFailures.set(tr, failure);',
  );
  change('if (attempts <= 1) {', 'if (attempts <= 1 || err?.name === "NISStartupTimeout") {');
  change(
    'Config.prototype.getModuleConfig = function (loadPath, response) {',
    'Config.prototype.getModuleConfig = function (loadPath, response, rejectInstantiation) {',
  );
  change(
    'WebAssembly.instantiateStreaming(Promise.resolve(r), imports).then(done);',
    'WebAssembly.instantiateStreaming(Promise.resolve(r), imports).then(done).catch(rejectInstantiation);',
  );
  change(
    'WebAssembly.instantiate(buffer, imports).then(done);\n\t\t\t\t\t});',
    'return WebAssembly.instantiate(buffer, imports);\n\t\t\t\t\t}).then(done).catch(rejectInstantiation);',
  );
  change(
    "const cloned = new Response(response.clone().body, { 'headers': [['content-type', 'application/wasm']] });",
    'nisStartupFailures.get(response)?.catch(reject);\n' +
    "\t\t\t\t\t\t\tconst cloned = new Response(response.clone().body, { 'headers': [['content-type', 'application/wasm']] });",
  );
  change(
    'Godot(me.config.getModuleConfig(loadPath, cloned)).then',
    'Godot(me.config.getModuleConfig(loadPath, cloned, reject)).then',
  );
  change(
    '\t\t\t\t\t\t\t\t\tresolve();\n\t\t\t\t\t\t\t\t});\n\t\t\t\t\t\t\t});\n\t\t\t\t\t\t});',
    '\t\t\t\t\t\t\t\t\tresolve();\n\t\t\t\t\t\t\t\t}).catch(reject);\n\t\t\t\t\t\t\t}).catch(reject);\n\t\t\t\t\t\t}).catch(reject);',
  );
  return js;
}
