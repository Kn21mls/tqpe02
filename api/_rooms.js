import {createRoomCode, roomCodePattern} from '../room-code.js';
import {createHash, randomBytes} from 'node:crypto';

const digest = token => createHash('sha256').update(token).digest('hex');

export function createRoomApi(query, fail) {
  let ready;
  function init() {
    return ready ??= query(`CREATE TABLE IF NOT EXISTS game_rooms(
      code TEXT PRIMARY KEY, host TEXT NOT NULL, guest TEXT,
      offer TEXT NOT NULL, answer TEXT, map_version TEXT NOT NULL,
      creator TEXT NOT NULL, expires TIMESTAMPTZ NOT NULL
    )`).catch(error => { ready = null; throw error; });
  }

  return async function rooms({method, path, body, headers, ip}) {
    if (method !== 'POST') fail(404, 'room-route');
    const action = path.split('/')[1];
    const code = body?.code;
    const version = body?.version;
    const sdp = body?.sdp;
    if (!['create', 'join', 'signal', 'answer', 'leave'].includes(action)) fail(404, 'room-route');
    if (action !== 'create' && (typeof code !== 'string' || !roomCodePattern.test(code))) fail(400, 'room-code');
    if (['create', 'join'].includes(action) && (typeof version !== 'string' || !/^[a-f0-9]{64}$/.test(version))) {
      fail(400, 'room-version');
    }
    if (['create', 'answer'].includes(action) && (typeof sdp !== 'string' || sdp.length > 12000 || !sdp.startsWith('v=0'))) {
      fail(400, 'room-signal');
    }
    const auth = typeof headers.authorization === 'string' && /^Bearer ([0-9a-f]{48})$/.exec(headers.authorization);
    if (['signal', 'answer', 'leave'].includes(action) && !auth) fail(401, 'room-token');

    await init();
    if (action === 'create') {
      await query('DELETE FROM game_rooms WHERE expires <= now()');
      const token = randomBytes(24).toString('hex');
      const newCode = createRoomCode();
      const creator = digest(ip || 'unknown');
      const rows = await query(`INSERT INTO game_rooms(code,host,offer,map_version,creator,expires)
        SELECT $1,$2,$3,$4,$5,now() + interval '3 minutes'
        WHERE (SELECT count(*) FROM game_rooms) < 12
          AND (SELECT count(*) FROM game_rooms WHERE creator=$5) < 2
        ON CONFLICT DO NOTHING RETURNING code`, [newCode, digest(token), sdp, version, creator]);
      if (!rows.length) fail(429, 'room-capacity');
      return {status: 201, json: {code: newCode, token}};
    }
    if (action === 'join') {
      const token = randomBytes(24).toString('hex');
      const rows = await query(`UPDATE game_rooms SET guest=$2
        WHERE code=$1 AND guest IS NULL AND expires>now() AND map_version=$3
        RETURNING offer`, [code, digest(token), version]);
      if (!rows.length) fail(409, 'room-unavailable');
      return {json: {token, sdp: rows[0].offer}};
    }

    const secret = digest(auth[1]);
    if (action === 'answer') {
      const rows = await query(`UPDATE game_rooms SET answer=$3, expires=now() + interval '3 minutes'
        WHERE code=$1 AND guest=$2 AND answer IS NULL AND expires>now() RETURNING code`, [code, secret, sdp]);
      if (!rows.length) fail(409, 'room-unavailable');
      return {json: {ok: true}};
    }
    if (action === 'leave') {
      await query('DELETE FROM game_rooms WHERE code=$1 AND (host=$2 OR guest=$2)', [code, secret]);
      return {json: {ok: true}};
    }
    const rows = await query('SELECT answer FROM game_rooms WHERE code=$1 AND host=$2 AND expires>now()', [code, secret]);
    if (!rows.length) fail(409, 'room-unavailable');
    return {json: {sdp: rows[0].answer}};
  };
}
