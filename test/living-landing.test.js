import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {gunzipSync} from 'node:zlib';
import {renderLivingLanding, splitLivingGeometry} from '../tools/build-living-landing.mjs';

const preview = await readFile(new URL('../dist/living-school.html', import.meta.url), 'utf8');
const landing = renderLivingLanding(preview);
const oldURLGuard = landing.match(/<head><script>([\s\S]*?)<\/script>/)[1];

test('menu and Look Around draw clean views directly; only crossfades composite', () => {
  const app = landing.split('// living-school/src/scene.js')[1];
  assert.ok(app && !/\bvhs\b|scanline|\bhaze\b|ps1-glitch|particleGain/i.test(app));
  assert.ok(!/id="vhs"|data-vhs/.test(landing));
  assert.ok(app.includes('key: "quality"'));
  assert.ok(app.includes('blend < 1 ? targets[0] : null'));
  assert.ok(/if \(blend < 1\) \{[^}]+renderer\.render\(post, ortho\)/.test(app));
});

test('soft light only changes RGB in the five embedded scenes', () => {
  const shots = JSON.parse(preview.match(/^\s*shots = (\[.*\]);$/m)[1]);
  const source = preview.match(/function prepareSoftLight\([\s\S]*?\n\}/)[0];
  const light = vm.runInNewContext('(' + source + ')', {shots});
  const scenes = [...preview.matchAll(/<script type="application\/octet-stream" id="living-geometry-(\d+)"[^>]*>([^<]*)<\/script>/g)];
  assert.equal(scenes.length, 5);
  for (const [, room, encoded] of scenes) {
    const raw = gunzipSync(Buffer.from(encoded, 'base64'));
    const lit = Uint8Array.from(raw);
    const count = raw.readUInt32LE(0);
    light(lit.buffer, count, Number(room));
    let changed = 0;
    for (let i = 0, p = 28; i < count; i++, p += 16) {
      for (let k = p; k < p + 3; k++) {
        if (lit[k] !== raw[k]) changed++;
        lit[k] = raw[k];
      }
    }
    assert.ok(changed > 0 && raw.equals(lit), 'RGB-only changes for scene ' + room);
  }
});

test('bare root opens the title screen while room invitations bypass the homepage redirect', async () => {
  const redirects = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8')).redirects;
  assert.deepEqual(redirects.find(r => r.source === '/'), {
    source: '/', missing: [{type: 'query', key: 'room'}], destination: '/welcome.html', permanent: false,
  });
  assert.ok(!redirects.some(r => r.source.startsWith('/godot')));
});

test('legacy welcome shell passes invite and game parameters to the legacy client', () => {
  for (const [search, hash, expected] of [
    ['', '', undefined], ['?ref=news', '', undefined],
    ['?room=A1B2C3D4E5', '', '/index.html?room=A1B2C3D4E5'],
    ['?bottleChallenge=1', '#play', '/index.html?bottleChallenge=1#play'],
    ['', '#hunt', '/index.html#hunt'],
  ]) {
    let redirected;
    vm.runInNewContext(oldURLGuard, {location: {search, hash, replace: value => { redirected = value; }}, URLSearchParams});
    assert.equal(redirected, expected);
  }
});

test('3D landing retains the original scene and both game entries work without JS', () => {
  assert.match(landing, /id="open-title" href="\/welcome\.html"/);
  assert.match(landing, /id="enter-game" href="\/room-305\/index.html#solo"/);
  assert.match(landing, /id="open-room305" href="\/room-305\/index.html#solo"/);
  assert.match(landing, /id="launch"/);
  const assets = source => [...source.matchAll(/<script type="application\/octet-stream"[^>]*>([^<]*)<\/script>/g)].map(m => m[1]);
  assert.deepEqual(assets(landing), assets(preview));
});

test('production loads the original menu meshes separately from the entry HTML', () => {
  const {html, assets} = splitLivingGeometry(landing);
  const original = Array.from(landing.matchAll(/type="application\/octet-stream"[^>]*>([^<]+)<\/script>/g),
    ([, encoded]) => Buffer.from(encoded, 'base64'));
  assert.deepEqual([...assets.values()], original);
  for (const path of assets.keys()) assert.ok(html.includes('data-src="/' + path + '"'));
  assert.ok(Buffer.byteLength(html) * 6 < Buffer.byteLength(landing));
  assert.match(html, /fetch\(node.dataset.src, \{signal, priority: "low"\}\)/);
});

test('the old title is absent from both game entry documents', async () => {
  for (const path of ['../dist/index.html', '../dist/room-305/index.html']) {
    const shell = await readFile(new URL(path, import.meta.url), 'utf8');
    assert.doesNotMatch(shell, /class="menu-head"|id="menu-play"|class="cam-osd"/);
    assert.match(shell, /id="screen-room"/);
    assert.match(shell, /id="start-solo"/);
  }
});

test('Play launches RC07 directly for Free Play and retains every other modes route', () => {
  const bind = landing.match(/<script>\s*(\(\(\) => \{\s*const link = document\.getElementById\('enter-game'\)[\s\S]*?)<\/script>/)[1];
  for (const [mode, expected, search = '', stream = ''] of [
    [0, '/room-305/index.html#solo'],
    [1, '/index.html?play-mode=hunt#play'],
    [2, '/index.html?play-mode=chaos#play'],
    [3, '/index.html?play-mode=seek#play'],
    [4, '/index.html?play-mode=operators#play'],
    [0, '/room-305/index.html?mapStream=1#solo', '?mapStream=1&other=omitted', '?mapStream=1'],
    [0, '/room-305/index.html#solo', '?mapStream=0'],
    [2, '/index.html?play-mode=chaos#play', '?mapStream=1', '?mapStream=1'],
  ]) {
    const links = {'enter-game': {}, 'open-rooms': {}, 'open-room305': {}};
    vm.runInNewContext(bind, {
      document: {body: {dataset: {mode: String(mode)}}, getElementById: id => links[id]},
      location: {search}, URLSearchParams,
      MutationObserver: class { observe() {} },
    });
    assert.equal(links['enter-game'].href, expected);
    assert.equal(links['open-room305'].href, '/room-305/index.html' + stream + '#solo');
    assert.match(links['open-rooms'].href, /^\/index\.html\?entry=join/);
  }
});
