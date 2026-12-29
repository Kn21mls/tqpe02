import {execFileSync} from 'node:child_process';
import {appendFile, readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import {compileSiteBundles} from './build-site.mjs';

export const productionSites = ['https://nisfiles.vercel.app', 'https://tqpe02.vercel.app'];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

export async function releaseFingerprints(sha) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('Expected the GitHub release SHA.');
  const currentMapPath = 'room-305/school-map.json';
  const {version} = JSON.parse(await readFile('dist/' + currentMapPath, 'utf8'));
  if (!/^[a-f0-9]{64}$/.test(version)) throw new Error('Invalid RC07 manifest version.');
  const staticFiles = ['index.html', 'school-map.json', 'room-service.json',
    'room-305/online.html', currentMapPath, `room-305/maps/nav-network-v1-${version}.json`];
  const v107MapPath = 'room-305/school-v107.json';
  const v107 = JSON.parse(await readFile('dist/' + v107MapPath, 'utf8'));
  if (!/^[a-f0-9]{64}$/.test(v107.version)) throw new Error('Invalid v107 manifest version.');
  staticFiles.push(v107MapPath, `room-305/maps/nav-network-v1-${v107.version}.json`,
    `room-305/maps/interactions-v1-${v107.version}.json`);
  // Same school build drives solo and negotiated network play. Probe the exact
  // public entry and all its immutable imports before announcing the map.
  const current = 'room-305/_solo/';
  const seen = new Set();
  async function markCurrent(file) {
    if (seen.has(file)) return;
    seen.add(file);
    const source = await readFile('dist/' + current + file, 'utf8');
    staticFiles.push(current + file);
    const imports = [...source.matchAll(/["']\.\/(chunks\/[a-z0-9-]+\.js|[a-z0-9]+(?:-[a-z0-9]+)+\.js)["']/gi)];
    await Promise.all(imports.map(([,name]) => markCurrent(file.startsWith('chunks/') && !name.startsWith('chunks/') ? 'chunks/' + name : name)));
  }
  await markCurrent('app.js');
  const fixed = await Promise.all(staticFiles.map(async file => [file, hash(await readFile('dist/' + file))]));
  // Vercel can report its packaging checkout as dirty; this bit is diagnostic
  // only. Compile both possibilities from the same verified source and SHA so
  // content-hashed imports are checked, not ignored or inferred from live JS.
  return Promise.all([false, true].map(async dirty => {
    const bundles = await compileSiteBundles({sha, dirty});
    return new Map([...fixed, ...[...bundles].filter(([file]) =>
      file === 'app.js' || file === 'room-qr.js' || /^chunks\/.+\.js$/.test(file)
    ).map(([file, bytes]) => ['_build/' + file, hash(bytes)])]);
  }));
}

export async function siteMatchesRelease(fingerprints, read) {
  const actual = new Map();
  const match = async ([name, digest]) => {
    if (!actual.has(name)) actual.set(name, Promise.resolve().then(() => read(name))
      .then(bytes => bytes == null ? null : hash(bytes)).catch(() => null));
    return await actual.get(name) === digest;
  };
  // A single coherent variant must match; never mix files across builds.
  const whole = await Promise.all(fingerprints.map(async variant =>
    (await Promise.all([...variant].map(match))).every(Boolean)));
  return whole.some(Boolean);
}

export function readDeployedBundle(site, sha) {
  return async file => {
    const url = new URL('/' + file, site);
    url.searchParams.set('release', sha);
    const res = await fetch(url, {redirect: 'error', signal: AbortSignal.timeout(8000)});
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
  };
}

async function main() {
  const sha = process.env.GITHUB_SHA;
  const git = (...args) => execFileSync('git', args, {encoding:'utf8', timeout:15000}).trim();
  if (git('rev-parse', 'HEAD') !== sha) throw new Error('Worker checkout does not match the GitHub SHA.');
  execFileSync('git', ['diff', '--quiet', 'HEAD', '--']);
  const fingerprints = await releaseFingerprints(sha);
  const deadline = Date.now() + 7 * 60_000;
  const report = current => appendFile(process.env.GITHUB_OUTPUT, 'current=' + current + '\n');
  function currentMain() {
    return git('ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0] === sha;
  }
  while (Date.now() < deadline) {
    if (!currentMain()) {
      console.log('A newer main commit supersedes this release.');
      await report(false);
      return;
    }
    const matches = await Promise.all(productionSites.map(site =>
      siteMatchesRelease(fingerprints, readDeployedBundle(site, sha))));
    if (matches.every(Boolean)) {
      if (!currentMain()) {
        console.log('A newer main commit supersedes this release.');
        await report(false);
        return;
      }
      console.log('Both public sites serve the requested map, lobby and game bundle.');
      await report(true);
      return;
    }
    await wait(12000);
  }
  throw new Error('Vercel has not published the matching build on both public sites. Worker was not deployed.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
