// GODOT=/path/to/godot node godot/tests/room_boot_pair.mjs [hunt|seek|chaos|operators] [--objective|--shove|--carry]
// Two separate game processes. Default: loopback LAN RC07. Set the documented
// NIS_ROOM_TEST_ORIGIN=http://127.0.0.1:4691 for the local Workerd pair.
// No test hook in the production scene and no admission ticket written to disk.
import {spawn} from 'node:child_process';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const mode = process.argv[2] ?? 'hunt';
if (!['hunt','seek','chaos','operators'].includes(mode)) throw new Error('Unknown room mode');
const objective = process.argv[3] === '--objective';
const shove = process.argv[3] === '--shove';
const carry = process.argv[3] === '--carry';
if ((shove || carry) && mode !== 'chaos') throw new Error('Shove scenario requires Chaos');
if (objective && !['chaos','operators','seek'].includes(mode)) throw new Error('Objective scenario requires chaos, operators, or seek');
const scenario = carry ? 'player_carry_match' : shove ? 'player_shove_match' : objective ? `${mode}_match` : 'room_boot_client';
const dir = await mkdtemp(join(tmpdir(), 'nis-godot-room-'));
const game = fileURLToPath(new URL('..', import.meta.url));
const clients = [];
function start(role) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.GODOT || 'godot', [
      '--headless', '--max-fps', mode === 'seek' && objective ? '25' : '45', '--path', game, '--log-file', join(dir, role + '.log'),
      '--script', `res://tests/${scenario}.gd`, '--', mode, role,
    ], {env:{...process.env, NIS_ROOM_TEST_DIR:dir, XDG_DATA_HOME:join(dir, role)}, timeout:objective ? 175000 : 110000});
    clients.push(child);
    let errors = false, passed = false;
    child.on('error', reject);
    child.stdout.setEncoding('utf8').on('data', data => {
      passed ||= data.includes('ROOM_BOOT_PASS');
      process.stdout.write(role + ': ' + data);
    });
    child.stderr.setEncoding('utf8').on('data', data => {
      errors ||= /(?:SCRIPT )?ERROR:|ROOM_BOOT_FAIL/.test(data);
      process.stderr.write(role + ': ' + data);
    });
    child.on('close', code => {
      if (code !== 0 || errors || !passed) reject(new Error(role + ' exited without success'));
      else resolve();
    });
  });
}
const results = (carry ? ['host','guest','ally'] : ['host','guest']).map(start);
try {
  await Promise.all(results);
} finally {
  for (const client of clients) if (client.exitCode === null && client.signalCode === null) client.kill();
  await Promise.allSettled(results);
  await rm(dir, {recursive:true, force:true});
}
