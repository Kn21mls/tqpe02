import {createHash, randomBytes} from 'node:crypto';

const digest = token => createHash('sha256').update(token).digest('hex');

export function createRoomApi(query, fail) {
  let ready;
  function init() {
    return ready ??= (async () => { await query(`CREATE TABLE IF NOT EXISTS game_rooms(
      code TEXT PRIMARY KEY, host TEXT NOT NULL, guest TEXT,
      offer TEXT NOT NULL, answer TEXT, map_version TEXT NOT NULL,
      creator TEXT NOT NULL, expires TIMESTAMPTZ NOT NULL
    )`);
      await query(`ALTER TABLE game_rooms ADD COLUMN IF NOT EXISTS host_pose TEXT,
        ADD COLUMN IF NOT EXISTS guest_pose TEXT`);
    })().catch(error => { ready = null; throw error; });
  }

  return async function rooms({method, path, body, headers, ip}) {
    if (method !== 'POST') fail(404, 'room-route');
    const action = path.split('/')[1];
    const code = body?.code;
    const version = body?.version;
    const sdp = body?.sdp;
    if (!['create', 'join', 'signal', 'answer', 'relay', 'leave'].includes(action)) fail(404, 'room-route');
    if (action !== 'create' && (typeof code !== 'string' || !/^[A-F0-9]{10}$/.test(code))) fail(400, 'room-code');
    if (['create', 'join'].includes(action) && (typeof version !== 'string' || !/^[a-f0-9]{64}$/.test(version))) {
      fail(400, 'room-version');
    }
    if (['create', 'answer'].includes(action) && (typeof sdp !== 'string' || sdp.length > 12000 || (!sdp.startsWith('v=0') && !(action === 'create' && sdp === 'relay')))) {
      fail(400, 'room-signal');
    }
    const auth = typeof headers.authorization === 'string' && /^Bearer ([0-9a-f]{48})$/.exec(headers.authorization);
    if (['signal', 'answer', 'relay', 'leave'].includes(action) && !auth) fail(401, 'room-token');

    await init();
    if (action === 'create') {
      await query('DELETE FROM game_rooms WHERE expires <= now()');
      const token = randomBytes(24).toString('hex');
      const newCode = randomBytes(5).toString('hex').toUpperCase();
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
      const rows = await query(`UPDATE game_rooms SET guest=$2,
        expires=CASE WHEN offer='relay' THEN now() + interval '5 minutes' ELSE expires END
        WHERE code=$1 AND guest IS NULL AND expires>now() AND map_version=$3
        RETURNING offer`, [code, digest(token), version]);
      if (!rows.length) fail(409, 'room-unavailable');
      return {json: {token, sdp: rows[0].offer}};
    }

    const secret = digest(auth[1]);
    if (action === 'relay') {
      const pose = body?.pose;
      if (pose != null && (!Array.isArray(pose) || pose.length !== 3 ||
          !pose.every(value => Number.isFinite(value) && Math.abs(value) <= 1000))) fail(400, 'room-pose');
      const rows = await query(`UPDATE game_rooms SET
        host_pose=CASE WHEN host=$2 THEN COALESCE($3,host_pose) ELSE host_pose END,
        guest_pose=CASE WHEN guest=$2 THEN COALESCE($3,guest_pose) ELSE guest_pose END
        WHERE code=$1 AND offer='relay' AND expires>now() AND (host=$2 OR guest=$2)
        RETURNING guest IS NOT NULL AS connected,
          CASE WHEN host=$2 THEN guest_pose ELSE host_pose END AS pose`, [code, secret, pose == null ? null : JSON.stringify(pose)]);
      if (!rows.length) fail(409, 'room-unavailable');
      return {json: {connected: rows[0].connected, pose: JSON.parse(rows[0].pose)}};
    }
    if (action === 'answer') {
      const rows = await query(`UPDATE game_rooms SET answer=$3, expires=now() + interval '3 minutes'
        WHERE code=$1 AND guest=$2 AND answer IS NULL AND offer<>'relay' AND expires>now() RETURNING code`, [code, secret, sdp]);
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
