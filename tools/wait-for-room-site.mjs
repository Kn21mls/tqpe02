import {execFileSync} from 'node:child_process';
import {appendFile, readFile, readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';

const sites = ['https://nisfiles.vercel.app', 'https://tqpe02.vercel.app'];
const chunks = (await readdir('dist/_build/chunks')).filter(file => file.endsWith('.js')).sort();
const files = ['index.html', 'school-map.json', 'room-service.json', '_build/app.js', '_build/room-qr.js',
  ...chunks.map(file => '_build/chunks/' + file)];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const expected = await Promise.all(files.map(file => readFile('dist/' + file).then(hash)));
const deadline = Date.now() + 7 * 60_000;

while (Date.now() < deadline) {
  const main = execFileSync('git', ['ls-remote', 'origin', 'refs/heads/main'], {encoding:'utf8', timeout: 15000}).split(/\s/)[0];
  if (main !== process.env.GITHUB_SHA) {
    console.log('A newer main commit supersedes this release.');
    await appendFile(process.env.GITHUB_OUTPUT, 'current=false\n');
    process.exit(0);
  }
  const matches = await Promise.all(sites.flatMap(site => files.map(async (file, i) => {
    try {
      const res = await fetch(site + '/' + file + '?release=' + process.env.GITHUB_SHA, {signal: AbortSignal.timeout(8000)});
      return res.ok && hash(Buffer.from(await res.arrayBuffer())) === expected[i];
    } catch {
      return false;
    }
  })));
  if (matches.every(Boolean)) {
    console.log('Both public sites serve the requested map, lobby and game bundle.');
    await appendFile(process.env.GITHUB_OUTPUT, 'current=true\n');
    process.exit(0);
  }
  await wait(12000);
}
throw new Error('Vercel has not published the matching build on both public sites. Worker was not deployed.');
