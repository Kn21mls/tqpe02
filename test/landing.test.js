import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, readdir} from 'node:fs/promises';
import vm from 'node:vm';
import {END, beats, frameAt, links, modes, nextBeat, quadAt, quadMatrix, readFlightHeader, streamFlight, tv} from '../landing-flight.js';
import {offeredModes} from '../game-modes.js';

const dist = new URL('../dist/', import.meta.url);
const page = await readFile(new URL('welcome.html', dist), 'utf8');
const source = await readFile(new URL('../landing.js', import.meta.url), 'utf8');
const css = await readFile(new URL('landing.css', dist), 'utf8');
const oldURLGuard = page.match(/<head>\s*<script>([\s\S]*?)<\/script>/)[1];

test('old invitations and mode links leave the title for the game before anything loads', () => {
  for (const [search, hash, expected] of [
    ['', '', undefined], ['?ref=news', '', undefined], ['?mapStream=1', '', undefined],
    ['?room=A1B2C3D4E5', '', '/index.html?room=A1B2C3D4E5'],
    ['?play-mode=hunt', '#play', '/index.html?play-mode=hunt#play'],
    ['', '#hunt', '/index.html#hunt'], ['', '#solo', '/index.html#solo'],
  ]) {
    let redirected;
    vm.runInNewContext(oldURLGuard, {location: {search, hash, replace: value => { redirected = value; }}, URLSearchParams});
    assert.equal(redirected, expected, search + hash);
  }
});

test('every mode link goes where the game expects it', () => {
  assert.deepEqual([...modes], [...offeredModes]);
  const plain = links('free');
  assert.equal(plain.play('free'), '/room-305/index.html#solo');
  assert.equal(plain.play('hunt'), '/room-305/index.html#hunt', 'a solo Hunt starts at once');
  assert.equal(plain.play('seek'), '/index.html?play-mode=seek#play');
  assert.equal(plain.play('operators'), '/index.html?play-mode=operators#play');
  assert.equal(plain.room('join'), '/index.html?entry=join');
  assert.equal(links('chaos').room('create'), '/index.html?entry=create&play-mode=chaos');
  const streamed = links('free', '?mapStream=1&other=omitted');
  assert.equal(streamed.play('free'), '/room-305/index.html?mapStream=1#solo');
  assert.equal(streamed.play('hunt'), '/room-305/index.html#hunt');
  assert.equal(links('free', '?mapStream=0').solo, '/room-305/index.html#solo');
});

test('the menu is complete without JavaScript', () => {
  const anchors = [...page.matchAll(/<a\b([^>]*)>/g)].map(([, a]) => ({
    href: a.match(/\bhref="([^"]*)"/)?.[1], mode: a.match(/data-mode="([^"]*)"/)?.[1], rooms: a.match(/data-rooms="([^"]*)"/)?.[1],
  }));
  assert.ok(anchors.every(a => a.href));
  const to = links('free');
  for (const a of anchors) {
    if (a.mode) assert.equal(a.href, to.play(a.mode));
    if (a.rooms) assert.equal(a.href, to.room(a.rooms));
  }
  // Modes: the fan and the side sheet.
  for (const id of modes) assert.equal(anchors.filter(a => a.mode === id).length, 2, id);
  for (const href of ['/look.html', '/index.html?entry=about', '/index.html?entry=help']) assert.ok(anchors.some(a => a.href === href), href);
  assert.match(page, /id="enter-game" data-play href="\/room-305\/index.html#hunt" aria-keyshortcuts="Enter"/);
  assert.match(page, /id="open-rooms"/);
});

test('every visible Russian line has an English one', () => {
  const text = page.slice(page.indexOf('<body'))
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<span lang="ru">[^<]*<\/span>(?=<span lang="en">)/g, '')
    .replace(/<(\w+)[^>]*\bdata-en="[^"]+"[^>]*>[^<]*<\/\1>/g, '')
    .replace(/<b>Русский<\/b>/, '');
  assert.doesNotMatch(text.replace(/<[^>]*>/g, ''), /[а-яё]/i);
  for (const [tag, label] of page.matchAll(/<[^>]*aria-label="([^"]*[а-яё][^"]*)"[^>]*>/gi)) assert.match(tag, /data-en-label="[^"]+"/, label);
});

test('the flight rests on five beats and walks between them both ways', () => {
  const stops = Object.values(beats);
  assert.deepEqual(stops, [...stops].sort((a, b) => a - b));
  const down = [0], up = [END];
  while (down.at(-1) < END) down.push(nextBeat(down.at(-1)));
  while (up.at(-1) > 0) up.push(nextBeat(up.at(-1), -1));
  assert.deepEqual(down, stops);
  assert.deepEqual(up, [...stops].reverse());
});

test('a menu second falls between the right two frames', () => {
  const times = [0, 1, 2, 4];
  assert.deepEqual(frameAt(times, -1), {i: 0, k: 0});
  assert.deepEqual(frameAt(times, .25), {i: 0, k: .25});
  assert.deepEqual(frameAt(times, 2), {i: 2, k: 0});
  assert.deepEqual(frameAt(times, 3), {i: 2, k: .5});
  assert.deepEqual(frameAt(times, 9), {i: 3, k: 0});
});

const film = (await readdir(new URL('landing/', dist))).filter(name => name.startsWith('flight-'));
const bytes = await readFile(new URL('landing/' + film[0], dist));

test('the page asks for the one film that ships, under a name made from its content', async () => {
  assert.equal(film.length, 1);
  assert.equal(film[0], 'flight-' + createHash('sha256').update(bytes).digest('hex').slice(0, 16) + '.bin');
  assert.ok(source.includes("'/landing/" + film[0] + "'"));
  const {headers} = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.ok(headers.some(h => h.source.startsWith('/landing/flight-') && /immutable/.test(h.headers[0].value)));
});

test('the film covers the whole flight and stays light', () => {
  const {frames, size, width, height} = readFlightHeader(bytes);
  assert.equal(size, bytes.length);
  assert.ok(size < 6e6, 'film is ' + size + ' bytes');
  assert.equal(width * 9, height * 16);
  assert.equal(frames[0].t, 0);
  assert.ok(Math.abs(frames.at(-1).t - END) < 1e-4);
  for (let i = 1; i < frames.length; i++) {
    const gap = frames[i].t - frames[i - 1].t;
    assert.ok(gap > 0 && gap < .2, 'gap before frame ' + i);
  }
  for (const {offset} of frames) {
    assert.equal(bytes.toString('latin1', offset, offset + 4), 'RIFF');
    assert.equal(bytes.toString('latin1', offset + 8, offset + 12), 'WEBP');
  }
});

test('every scene has its picture early, then the whole flight a sparse pass', () => {
  const {frames, arrival} = readFlightHeader(bytes), times = frames.map(f => f.t);
  assert.deepEqual([...arrival].sort((a, b) => a - b), frames.map((_, i) => i));
  const within = limit => frames.filter(f => f.offset + f.length <= limit).map(f => f.t);
  for (const [name, t] of Object.entries(beats)) {
    const nearest = times.reduce((a, b) => Math.abs(b - t) < Math.abs(a - t) ? b : a);
    assert.ok(within(150e3).includes(nearest), name);
  }
  const sparse = within(bytes.length / 4);
  for (let i = 1; i < sparse.length; i++) assert.ok(sparse[i] - sparse[i - 1] < .4, 'gap at ' + sparse[i]);
  assert.ok(END - sparse.at(-1) < 1e-4);
});

test('frames are handed over as they arrive, whatever the network chunks', async () => {
  const {frames, arrival} = readFlightHeader(bytes);
  for (const chunk of [7000, 65536, bytes.length]) {
    const got = [], body = new ReadableStream({
      start(out) {
        for (let i = 0; i < bytes.length; i += chunk) out.enqueue(new Uint8Array(bytes.subarray(i, i + chunk)));
        out.close();
      },
    });
    let header;
    await streamFlight(body, h => { header = h; }, (i, part) => { assert.ok(header); assert.equal(i, arrival[got.length]); got.push(part); });
    assert.equal(got.length, frames.length);
    for (const n of [0, 1, frames.length - 1]) {
      const i = arrival[n];
      assert.ok(Buffer.from(got[n]).equals(bytes.subarray(frames[i].offset, frames[i].offset + frames[i].length)));
    }
  }
  const cut = new ReadableStream({start(out) { out.enqueue(new Uint8Array(bytes.subarray(0, 40000))); out.close(); }});
  await assert.rejects(streamFlight(cut, () => {}, () => {}), /ended early/);
  assert.throws(() => readFlightHeader(new Uint8Array(32)), /Not a menu film/);
});

test('every picture the page names is in dist', async () => {
  const names = new Set([...(page + source).matchAll(/\/landing\/([\w-]+\.webp)/g)].map(m => m[1]));
  assert.equal(names.size, offeredModes.length + 1);
  for (const [, losses] of source.matchAll(/const losses = \[(.*)\];/g)) for (const [, name] of losses.matchAll(/'([\w-]+)'/g)) names.add(name + '.webp');
  assert.equal(names.size, offeredModes.length + 7);
  for (const name of names) {
    const picture = await readFile(new URL('landing/' + name, dist));
    assert.ok(picture.length > 2000 && picture.length < 220000, name + ' ' + picture.length);
  }
});

test('calm visitors and hidden tabs get no motion', () => {
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /\.is-calm \.film, \.is-calm \.grain/);
  assert.match(css, /\.is-away \.film, \.is-away \.grain \{ animation-play-state: paused \}/);
  assert.match(source, /if \(!anomalies \|\| calm\(\)\) \{ watched = 0; wake\(true\); return quietLamps\(\); \}/);
  assert.match(source, /if \(!raf && !document\.hidden\)/);
});

test('the hissing screen lands exactly on the corners of the rendered TV', () => {
  assert.ok(tv.length > 4 && tv.every(row => row.length === 9));
  assert.deepEqual(quadAt(tv, tv[0][0]), tv[0].slice(1));
  const quad = quadAt(tv, 5.7), m = quadMatrix(160, 90, quad);
  [[0, 0], [160, 0], [160, 90], [0, 90]].forEach(([x, y], i) => {
    const w = m[3] * x + m[7] * y + m[15];
    assert.ok(Math.abs((m[0] * x + m[4] * y + m[12]) / w - quad[i * 2]) < 1e-6);
    assert.ok(Math.abs((m[1] * x + m[5] * y + m[13]) / w - quad[i * 2 + 1]) < 1e-6);
  });
});
