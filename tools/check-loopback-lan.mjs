import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
// Reproduce a restricted container with usable loopback TCP but no
// access to host interface discovery. No networking behavior is mocked.
const noInterfaces = 'data:text/javascript,' + encodeURIComponent(`
  import os from 'node:os';
  import {syncBuiltinESMExports} from 'node:module';
  os.networkInterfaces = () => { throw Object.assign(new Error('interface enumeration denied'), {code: 'EPERM'}); };
  syncBuiltinESMExports();
`);
const devSocket = 'ws://127.0.0.1:8787/socket';

async function check(mode, flags, workerURL = '') {
  const child = spawn(process.execPath, ['--import', noInterfaces, 'tools/lan-server.js', ...flags], {
    cwd: root, env: {...process.env, NIS_LAN_PORT: process.env.NIS_LAN_PORT || '0',
      NIS_DEV_ROOM_SOCKET_URL: workerURL}, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  const closed = once(child, 'close');
  let timer;
  try {
    const link = await Promise.race([
      new Promise(resolve => {
        child.stdout.on('data', chunk => {
          output += chunk;
          const base = output.match(/http:\/\/127\.0\.0\.1:[1-9]\d*\//)?.[0];
          if (base) resolve(base);
        });
        child.stderr.on('data', chunk => { output += chunk; });
      }),
      closed.then(([code]) => { throw Error('Local LAN exited ' + code + ': ' + output); }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('LAN startup timed out: ' + output)), 60_000);
      }),
    ]);
    const base = new URL(link);
    const serviceResp = await fetch(new URL('room-service.json', base), {signal: AbortSignal.timeout(5_000)});
    assert.equal(serviceResp.status, 200);
    const service = await serviceResp.json();
    assert.equal(service.protocol, 1);
    assert.deepEqual(service.modes, ['hunt', 'chaos', 'seek', 'operators']);
    if (workerURL) {
      assert.equal(service.kind, 'online');
      assert.equal(service.socketURL, workerURL);
    } else {
      assert.equal(service.kind, 'lan');
      assert.equal(service.base, base.origin);
      assert.equal(service.socketURL, 'ws://' + base.host + '/api/lan/socket');
      const capabilities = await fetch(new URL('api/lan/rooms?capabilities=1', base), {signal: AbortSignal.timeout(5_000)});
      assert.equal(capabilities.status, 200);
      const path = flags.includes('--rc07') ? '../dist/room-305/school-map.json' : '../dist/school-map.json';
      const manifest = JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
      assert.deepEqual(await capabilities.json(),
        {operators:1,mapVersion: manifest.version,mapVersions:[manifest.version]});
    }
    console.log(mode + ': real loopback HTTP passed with interface enumeration forbidden');
  } finally {
    clearTimeout(timer);
    child.kill();
    await closed;
  }
}

await check('Legacy LAN', ['--loopback']);
await check('RC07 LAN', ['--loopback', '--rc07']);
await check('Local Worker frontend config', [], devSocket);
