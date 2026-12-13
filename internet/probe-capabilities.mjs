import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

export const publicOrigins = ['https://nisfiles.vercel.app', 'https://tqpe02.vercel.app'];

// This probe only reads the feature advertisement. In particular a legacy
// response's public room list never proves that private rooms are inactive.
export async function probeCapabilities({socketURL, listingURL}, request = fetch) {
  const url = new URL(socketURL);
  if (url.protocol !== 'wss:') throw new Error('Expected the configured public wss room URL');
  url.protocol = 'https:';
  const target = new URL(listingURL, url.origin);
  if (target.origin !== url.origin) throw new Error('Expected capabilities on the configured room origin');
  target.searchParams.set('mode', 'operators');
  target.searchParams.set('capabilities', '1');

  return Promise.all(publicOrigins.map(async origin => {
    const response = await request(target, {
      method: 'GET', headers: {Origin: origin}, redirect: 'error', signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new Error(`${origin}: capabilities HTTP ${response.status}`);
    if (response.headers.get('Access-Control-Allow-Origin') !== origin) {
      throw new Error(`${origin}: capabilities CORS does not allow this origin`);
    }
    const data = await response.json();
    if (data?.operators === 1) return {origin, operators: true};
    if (Array.isArray(data?.rooms)) return {origin, operators: false};
    throw new Error(`${origin}: unrecognized capabilities reply`);
  }));
}

export function requireOperators(advertisements) {
  if (advertisements.length !== publicOrigins.length ||
      publicOrigins.some(origin => !advertisements.some(reply => reply.origin === origin && reply.operators === true))) {
    throw new Error('Operators capability is not advertised on both public origins');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--require-operators')) throw new Error('Unknown option');
  const config = JSON.parse(await readFile(new URL('../dist/room-service.json', import.meta.url), 'utf8'));
  const advertisements = await probeCapabilities(config);
  for (const {origin, operators} of advertisements) console.log(`${origin}: Operators ${operators ? 'advertised' : 'not advertised'}`);
  if (args.includes('--require-operators')) requireOperators(advertisements);
}
