import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {renderLivingLanding} from '../tools/build-living-landing.mjs';

const preview = await readFile(new URL('../dist/living-school.html', import.meta.url), 'utf8');
const landing = renderLivingLanding(preview);
const oldURLGuard = landing.match(/<head><script>([\s\S]*?)<\/script>/)[1];

test('bare root opens Living School, but old invite and game routes retain parameters', async () => {
  const redirects = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8')).redirects;
  assert.deepEqual(redirects.find(r => r.source === '/'), {
    source: '/', missing: [{type: 'query', key: 'room'}], destination: '/welcome.html', permanent: false,
  });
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

test('3D landing retains the original scene and has a no-JS game link', () => {
  assert.match(landing, /id="enter-game" href="\/room-305\/index.html#solo"/);
  assert.match(landing, /id="launch"/);
  const assets = source => [...source.matchAll(/<script type="application\/octet-stream"[^>]*>([^<]*)<\/script>/g)].map(m => m[1]);
  assert.deepEqual(assets(landing), assets(preview));
});
