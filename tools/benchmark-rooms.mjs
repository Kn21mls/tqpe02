// npm install --prefix /tmp/nis-room-qa playwright@1.62.1 peerjs@1.5.5 peer@1.0.2
// NODE_PATH=/tmp/nis-room-qa/node_modules node tools/benchmark-rooms.mjs 4717 ws://127.0.0.1:4718/socket
// Run local Wrangler separately with CLIENT_ORIGIN=http://127.0.0.1:4717.
import {fork} from 'node:child_process';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {build} from 'esbuild';

const require = createRequire(import.meta.url);
if (process.argv[2] === '--broker') {
  const {PeerServer} = require('peer');
  PeerServer({port: 0, host: '127.0.0.1'}, server => process.send(server.address().port));
} else {
  await benchmark();
}

async function benchmark() {
  const {chromium} = require('playwright');
  const [port = '4717', endpoint = 'ws://127.0.0.1:4718/socket', selected = '2,4,8,12', transportList = 'peerjs,worker'] = process.argv.slice(2);
  const counts = selected.split(',').map(Number);
  const assets = new URL('../internet/assets/', import.meta.url);
  const [{version}, geometry, {outputFiles: [bundle]}] = await Promise.all([
    readFile(new URL('pin.json', assets), 'utf8').then(JSON.parse),
    readFile(new URL('arena.bin.gz', assets)).then(gunzipSync),
    build({entryPoints: ['tools/room-benchmark-browser.js'], alias: {peerjs: require.resolve('peerjs/dist/bundler.mjs')},
      bundle: true, write: false, format: 'esm', logLevel: 'silent'}),
  ]);
  const server = createServer((request, response) => {
    if (request.url === '/arena.bin') return response.writeHead(200).end(geometry);
    if (request.url === '/benchmark.js') return response.writeHead(200, {'Content-Type':'text/javascript'}).end(bundle.contents);
    response.writeHead(200, {'Content-Type':'text/html'}).end('<script type="module" src="/benchmark.js"></script>');
  });
  server.listen(Number(port), '127.0.0.1');
  await once(server, 'listening');
  const broker = fork(fileURLToPath(import.meta.url), ['--broker']);
  let browser;
  try {
    const brokerPort = await Promise.race([
      once(broker, 'message').then(([value]) => value),
      once(broker, 'exit').then(() => { throw new Error('PeerServer stopped before startup'); }),
    ]);
    browser = await chromium.launch({executablePath: process.env.NIS_CHROMIUM_PATH,
      args: ['--disable-background-timer-throttling']});
    const page = await browser.newPage();
    for (const transport of transportList.split(',')) {
      for (const count of counts) {
        await page.goto('http://127.0.0.1:' + port);
        await page.waitForFunction(() => Boolean(window.measureRoom));
        console.log(JSON.stringify(await page.evaluate(input => window.measureRoom(input), {
          transport, count, endpoint, brokerPort, version,
        })));
      }
    }
  } finally {
    await browser?.close();
    broker.kill();
    server.close();
  }
}
