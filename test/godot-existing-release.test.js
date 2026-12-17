import assert from 'node:assert/strict';
import test from 'node:test';
import {activeCheckpoint,confirmActiveWorker} from '../internet/check-existing-godot-release.mjs';

const active = '44444444-4444-4444-8444-444444444444';
const deploy = '55555555-5555-4555-8555-555555555555';
const other = '11111111-1111-4111-8111-111111111111';
const snapshot = versions => ({success:true,result:{deployments:[{id:deploy,versions}]}});
const full = snapshot([{percentage:100,version_id:active}]);
test('accepts only one existing deployment at approved active version', () => {
  assert.deepEqual(activeCheckpoint(full,active),{deployment:deploy,version:active});
  assert.throws(() => activeCheckpoint(full,other),/changed/);
  assert.throws(() => activeCheckpoint(full,'44444444'),/full active/);
  assert.throws(() => activeCheckpoint(snapshot([]),active),/one existing/);
  assert.throws(() => activeCheckpoint(snapshot([{percentage:50,version_id:active},{percentage:50,version_id:other}]),active),/one existing/);
  assert.throws(() => activeCheckpoint({success:false,result:null},active),/one existing/);
});

test('read-only check pins the worker, rejects redirects and keeps token out of error', async () => {
  const env={account:'0'.repeat(32),token:'mock-token-not-a-real-credential',expected:active};
  const res = await confirmActiveWorker(env,async (url,req) => {
    assert.equal(url,`https://api.cloudflare.com/client/v4/accounts/${env.account}/workers/scripts/nis-files-rooms/deployments`);
    assert.equal(req.redirect,'error');
    assert.equal(req.headers.Authorization,`Bearer ${env.token}`);
    assert.equal(req.method,undefined);
    return Response.json(full);
  });
  assert.equal(res.version,active);
  await assert.rejects(confirmActiveWorker(env,async () => new Response(env.token,{status:403})),
    error => error.message.includes('403') && !error.message.includes(env.token));
  let sent=false;
  await assert.rejects(confirmActiveWorker({...env,expected:'bad'},async () => {sent=true}),/Missing/);
  assert.equal(sent,false);
});
