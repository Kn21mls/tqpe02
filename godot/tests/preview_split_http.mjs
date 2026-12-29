// Local fixture for production-equivalent pack names and transfer headers;
// no browser, real map data, game server, or public HTTP endpoint needed.
import {strict as assert} from 'node:assert';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const server = createServer();
await new Promise((resolve, reject) => {
  server.once('error', reject).listen(0, '127.0.0.1', resolve);
});
const port = server.address().port;
await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
const root = await mkdtemp(join(tmpdir(), 'nis-preview-pack-'));
let child;
try {
  const data = Buffer.from('GDPC'.repeat(1024));
  const digest = createHash('sha256').update(data).digest('hex');
  const pack = `rc07-shared-${digest}.pck`;
  await Promise.all([writeFile(join(root, 'index.html'), 'fixture'), writeFile(join(root, 'index.pck'), data),
    writeFile(join(root, pack), data)]);
  child = spawn(process.execPath, [fileURLToPath(new URL('../tools/preview.mjs', import.meta.url)), root], {
    env: {...process.env, NIS_GODOT_PREVIEW_PORT: String(port)}, stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('preview did not start')), 3500);
    timer.unref();
    child.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`preview exited: ${code}`));
    });
    child.once('error', reject);
    child.stdout.once('data', () => {
      clearTimeout(timer);
      resolve();
    });
  });

  const base = `http://127.0.0.1:${port}/`;
  const shared = await fetch(base + pack, {headers: {'Accept-Encoding': 'gzip'}});
  assert.equal(shared.status, 200);
  assert.equal(shared.headers.get('content-type'), 'application/octet-stream');
  assert.equal(shared.headers.get('content-length'), String(data.length));
  assert.equal(shared.headers.get('content-encoding'), null);
  assert.equal(shared.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  const tag = shared.headers.get('etag');
  assert.equal(tag, `"sha256-${digest}"`);
  assert.deepEqual(Buffer.from(await shared.arrayBuffer()), data);
  const cached = await fetch(base + pack, {method: 'HEAD', headers: {'If-None-Match': tag}});
  assert.equal(cached.status, 304);

  const index = await fetch(base + 'index.pck', {method: 'HEAD', headers: {'Accept-Encoding': 'gzip'}});
  assert.equal(index.status, 200);
  assert.equal(index.headers.get('cache-control'), 'no-cache');
  assert.equal(index.headers.get('content-encoding'), 'gzip');
  assert.equal(index.headers.get('vary'), 'Accept-Encoding');
  console.log('PREVIEW_SPLIT_HTTP verified 12 pack/shell assertions');
} finally {
  if (child && child.exitCode === null && child.signalCode === null) {
    await new Promise(resolve => {
      child.once('exit', resolve);
      child.kill();
    });
  }
  await rm(root, {recursive: true, force: true});
}
