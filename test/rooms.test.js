import assert from 'node:assert/strict';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {createApi} from '../api/_core.js';

test('a room admits one compatible guest and protects signaling with separate tickets', async () => {
  const db = new PGlite();
  try {
    const api = createApi({query: async (sql, args) => (await db.query(sql, args)).rows});
    const request = (action, body, token) => api({
      method: 'POST', path: 'rooms/' + action, body, ip: '127.0.0.1',
      headers: token ? {authorization: 'Bearer ' + token} : {}
    });
    const version = 'a'.repeat(64);
    const sdp = 'v=0\r\n';
    const created = await request('create', {version, sdp});
    assert.equal(created.status, 201);
    const {code, token: host} = created.json;

    assert.equal((await request('join', {code, version: 'b'.repeat(64)})).status, 409);
    const joins = await Promise.all([request('join', {code, version}), request('join', {code, version})]);
    const accepted = joins.find(result => !result.status);
    assert.ok(accepted);
    assert.equal(accepted.json.sdp, sdp);
    assert.equal(joins.filter(result => result.status === 409).length, 1);
    const guest = accepted.json.token;
    assert.notEqual(guest, host);
    assert.equal((await request('signal', {code}, guest)).status, 409);
    assert.equal((await request('signal', {code})).status, 401);
    assert.equal((await request('answer', {code, sdp}, host)).status, 409);
    assert.equal((await request('answer', {code, sdp}, guest)).json.ok, true);
    assert.equal((await request('signal', {code}, host)).json.sdp, sdp);
    await request('leave', {code}, 'f'.repeat(48));
    assert.equal((await request('signal', {code}, host)).json.sdp, sdp);
    await request('leave', {code}, guest);
    assert.equal((await request('signal', {code}, host)).status, 409);
    const shared = (await request('create', {version, sdp: 'relay'})).json;
    assert.equal((await request('relay', {code: shared.code}, shared.token)).json.connected, false);
    const peer = (await request('join', {code: shared.code, version})).json;
    assert.equal(peer.sdp, 'relay');
    assert.equal((await request('relay', {code: shared.code}, 'f'.repeat(48))).status, 409);
    assert.equal((await request('relay', {code: shared.code, pose: [1, 2, 3]}, shared.token)).json.connected, true);
    assert.deepEqual((await request('relay', {code: shared.code, pose: [4, 5, 6]}, peer.token)).json.pose, [1, 2, 3]);
    assert.deepEqual((await request('relay', {code: shared.code}, shared.token)).json.pose, [4, 5, 6]);
  } finally {
    await db.close();
  }
});
