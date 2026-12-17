// Public release gate. This tool is read-only; it never creates rooms or
// writes to Cloudflare, even if the deployment preflight is rejected.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {godotRoomConfig} from '../tools/godot-room-config.mjs';
import {patchGodotLoader,patchGodotShell} from '../tools/godot-loader.mjs';
import {patchGodotWorldTransfer} from '../tools/godot-world-transfer.mjs';
import {patchGodotStartup} from '../tools/godot-startup-guard.mjs';

const origins = ['https://nisfiles.vercel.app','https://tqpe02.vercel.app'];
const name = 'nis-files-rooms';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const sha = data => createHash('sha256').update(data).digest('hex');

export function activeCheckpoint(reply, expected) {
  if (!uuid.test(expected ?? '')) throw new Error('Supply the full active Worker version UUID for rollback.');
  const row = reply?.result?.deployments?.[0];
  if (reply?.success !== true || !row || !uuid.test(row.id ?? '') ||
      !Array.isArray(row.versions) || row.versions.length !== 1 || row.versions[0]?.percentage !== 100 ||
      !uuid.test(row.versions[0]?.version_id ?? '')) {
    throw new Error('Cannot establish one existing Worker deployment at 100% traffic.');
  }
  if (row.versions[0].version_id !== expected) throw new Error('Active Worker version changed since approval. Stopping.');
  return {deployment:row.id, version:row.versions[0].version_id};
}

export async function confirmActiveWorker({account, token, expected}, request = fetch) {
  if (!/^[a-f0-9]{32}$/i.test(account ?? '') || !token || !uuid.test(expected ?? '')) {
    throw new Error('Missing Worker account, scoped deployment credential or rollback version.');
  }
  const response = await request(`https://api.cloudflare.com/client/v4/accounts/${account}/workers/scripts/${name}/deployments`,{
    headers:{Authorization:`Bearer ${token}`, Accept:'application/json'},
    redirect:'error', signal:AbortSignal.timeout(10000),
  });
  // Never echo an API response that could contain account metadata or emails.
  if (!response.ok || response.redirected) throw new Error(`Cannot verify the existing Worker (HTTP ${response.status}).`);
  return activeCheckpoint(await response.json(),expected);
}
async function verifyExactClient(request = fetch) {
  const files = ['index.html','index.js','index.pck'];
  const [html,js,pck] = await Promise.all(files.map(name => readFile('dist/godot/' + name)));
  const fingerprints = [
    sha(patchGodotShell(html.toString('utf8'))),
    sha(patchGodotStartup(patchGodotWorldTransfer(patchGodotLoader(js.toString('utf8'))))),
    sha(pck),
  ];
  if (!/^GDPC/.test(pck.subarray(0,4).toString('ascii'))) throw new Error('Godot export PCK is missing.');
  for (const origin of origins) for (const [i,file] of files.entries()) {
    const result = await request(`${origin}/godot/${file}`,{
      redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),
    });
    if (!result.ok || result.redirected || sha(Buffer.from(await result.arrayBuffer())) !== fingerprints[i]) {
      throw new Error(`The public Godot client for ${origin} does not match verified ${file}.`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const op = process.argv[2];
  if (op === 'preflight') {
    await verifyExactClient();
    const checkpoint = await confirmActiveWorker({account:process.env.CLOUDFLARE_ACCOUNT_ID,
      token:process.env.CLOUDFLARE_API_TOKEN, expected:process.env.EXPECTED_WORKER_VERSION});
    console.log('Verified same-name rollback checkpoint:',checkpoint.version,'deployment:',checkpoint.deployment);
  } else if (op === 'capabilities') {
    const config=JSON.parse(await readFile('dist/room-service.json','utf8'));
    for (let attempt=1;;attempt++) {
      try {
        await godotRoomConfig(config,{VERCEL_ENV:'production',NIS_GODOT_PUBLIC_ROOMS:'1'});
        console.log('Live existing Worker serves only the pinned Godot map on both sites.');
        break;
      } catch(error) {
        if (attempt === 5) throw error;
        await sleep(3000);
      }
    }
  } else {
    throw new Error('Expected preflight or capabilities (both read-only).');
  }
}
