import {test, expect} from '@playwright/test';
import {Box3, Matrix4, Vector3} from 'three';
import {prepareSourceArena} from './tools/export_arena_collision.js';
import {createSchoolInteractions} from './room-school.js';

function routesFrom(arena, spawn) {
  const point = new Vector3().fromArray(spawn);
  const start = arena.nodes.find(node => node.position.distanceToSquared(point) < 1e-8);
  if (!start) throw new Error('Room lobby spawn missing from current map navigation');
  const routes = new Map([[start, {previous: null, steps: 0}]]);
  const queue = [start];
  for (const node of queue) {
    for (const neighbor of node.links) {
      if (routes.has(neighbor)) continue;
      routes.set(neighbor, {previous: node, steps: routes.get(node).steps + 1});
      queue.push(neighbor);
    }
  }
  return routes;
}

function scenario({arena, hit, interactions}, spawns) {
  const routes = spawns.map(spawn => routesFrom(arena, spawn));
  const school = createSchoolInteractions(interactions, hit);
  const down = new Vector3(0,-1,0), up = new Vector3(0,1,0);
  let best;
  // Derive the reachable door and routes from the current map, not exported object names.
  for (const door of interactions.doors) {
    const center = new Vector3().fromArray(door.center);
    for (const node of routes[0].keys()) {
      if (!routes.every(paths => paths.has(node))) continue;
      const chest = node.position.clone().add(new Vector3(0, 1, 0));
      const heading = center.clone().sub(chest);
      const distance = heading.length();
      if (distance < 1.5 || distance > 2.4 || hit(chest, heading.normalize(), distance - .27)) continue;
      const steps = routes.reduce((total, paths) => total + paths.get(node).steps, 0);
      if (best && steps >= best.steps) continue;
      const bounds = new Box3(new Vector3().fromArray(door.min), new Vector3().fromArray(door.max));
      const local = bounds.getCenter(new Vector3());
      const closed = new Matrix4().fromArray(door.matrix);
      const clear = node.position.clone().addScaledVector(up, .45);
      for (const angle of [Math.PI / 2, Math.PI * 5 / 12, Math.PI / 3, Math.PI / 4]) {
        const matrix = closed.clone().multiply(new Matrix4().makeRotationY(angle));
        const blocked = local.clone().applyMatrix4(matrix);
        blocked.y = clear.y;
        // Same support height and an unobstructed centre line with the real
        // closed-door geometry. The legacy fixture could teleport through walls.
        const ground = hit(blocked, down, .55);
        if (!ground || Math.abs(ground.point.y - node.position.y) > .10 ||
            blocked.distanceToSquared(chest) > 3.3 ** 2 ||
            blocked.distanceToSquared(clear) < 1.3 ** 2 ||
            !school.propMotionClear({}, clear, blocked)) continue;
        // Let the guest stand behind rather than in the centreline of the
        // desk. The actor owns the desk, the other client is a real obstacle.
        const escape = blocked.clone().sub(clear).setY(0).normalize();
        const guest = node.position.clone().addScaledVector(escape, -.32);
        const guestChest = guest.clone().addScaledVector(up, 1);
        const guestDoor = center.clone().sub(guestChest);
        const reach = guestDoor.length();
        const guestGround = hit(guestChest, down, 1.18);
        if (!guestGround || Math.abs(guestGround.point.y - guest.y) > .1 ||
            reach > 2.75 || blocked.distanceToSquared(guestChest) > 3.35 ** 2 ||
            hit(guestChest, guestDoor.normalize(), reach - .27) ||
            !school.visible({}, chest, guestChest)) continue;
        const candidate = {id: itemId, state:'idle', p: clear.toArray()};
        const game = {items: new Map([[itemId, candidate]])};
        const peer = {id:'fixture-guest', pose:[...guest.toArray(), 0]};
        if (!school.command(game, peer, {type:'door', key:door.key, side:1}, 200, true)) continue;
        best = {node, guest, key: door.key, steps, blocked: blocked.toArray(), clear: clear.toArray()};
        break;
      }
    }
  }
  if (!best) throw new Error('No shared reachable door with room for a test barricade');
  return {...best, paths: routes.map((paths, index) => {
    const steps = [];
    for (let node = best.node; node; node = paths.get(node).previous) {
      steps.push([...node.position.toArray(), 0]);
    }
    steps.reverse();
    if (index === 1) steps.push([...best.guest.toArray(), 0]);
    return steps;
  })};
}

async function connect(page, {code, ticket, version}) {
  return page.evaluate(({code, ticket, version}) => new Promise((resolve, reject) => {
    const url = new URL('/api/lan/socket', location.href);
    url.protocol = 'ws:';
    const socket = new WebSocket(url);
    const state = window.physicsProbe = {socket, snapshot: null, sequence: 0, acks: {}};
    const timeout = setTimeout(() => reject(new Error('LAN admission timeout')), 10000);
    socket.onopen = () => socket.send(JSON.stringify({type: 'enter', mode: 'chaos', code, ticket, version, commandAcks: true}));
    socket.onmessage = ({data}) => {
      const frame = JSON.parse(data);
      if (frame.type === 'welcome') { clearTimeout(timeout); resolve(frame); }
      if (frame.type === 'error') { clearTimeout(timeout); reject(new Error(frame.error)); }
      if (frame.type === 'snapshot') state.snapshot = frame;
      if (frame.type === 'command-ack') state.acks[frame.seq] = frame.accepted;
    };
    socket.onerror = () => { clearTimeout(timeout); reject(new Error('LAN WebSocket failed')); };
  }), {code, ticket, version});
}

async function walk(page, id, path) {
  for (const pose of path) {
    // A single pose can arrive too soon for the room's 30 ms input throttle.
    // Retry on the client's normal cadence until that pose is acknowledged by a snapshot.
    await expect.poll(() => page.evaluate(({id, pose}) => {
      const state = window.physicsProbe;
      state.socket.send(JSON.stringify({type: 'pose', pose}));
      const accepted = state.snapshot?.players.find(player => player.id === id)?.pose;
      return accepted?.slice(0, 3).map((v, index) => Number(Math.abs(v - pose[index]).toFixed(2)));
    }, {id, pose}), {intervals: [75], timeout: 5000, message: 'Accept walking pose: ' + pose.join(',')})
      .toEqual([0, 0, 0]);
  }
}

async function command(page, packet) {
  const seq = await page.evaluate(packet => {
    const state = window.physicsProbe;
    const seq = ++state.sequence;
    state.socket.send(JSON.stringify({...packet, seq, round: 0}));
    return seq;
  }, packet);
  await page.waitForFunction(seq => Object.hasOwn(window.physicsProbe.acks, seq), seq);
  return page.evaluate(seq => window.physicsProbe.acks[seq], seq);
}

const itemId = 'desk_laminate_001#lan-physics-probe';
const furniture = (action, p) => ({type: 'item', action, id: itemId, heavy: true, pose: [...p, 0, 0, 0, 1]});

async function itemState(pages, p, owner, state) {
  return Promise.all(pages.map(async page => {
    await page.waitForFunction(({p, owner, state, itemId}) => {
      const item = window.physicsProbe.snapshot?.game.items?.find(item => item.id === itemId);
      return item?.owner === owner && item.state === state && p.every((v, index) => Math.abs(v - item.p[index]) < .001);
    }, {p, owner, state, itemId});
    return page.evaluate(id => window.physicsProbe.snapshot.game.items.find(item => item.id === id), itemId);
  }));
}

test('two LAN browser clients share a furniture barricade, shove and ownership release', async ({browser}) => {
  const origin = process.env.NIS_TEST_ROOM_ORIGIN;
  test.skip(!origin, 'requires a local LAN server with the current map');
  test.setTimeout(120000);
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  try {
    const pages = await Promise.all(contexts.map(context => context.newPage()));
    const [host, guest] = pages;
    await Promise.all(pages.map(page => page.goto(new URL('/school-map.json', origin).href)));
    const mapData = await prepareSourceArena();
    const version = mapData.map.version;
    const a = await connect(host, {version});
    const b = await connect(guest, {code: a.code, version});
    expect(a.id).not.toBe(b.id);
    expect(a.code).toBe(b.code);
    const spawns = await Promise.all(pages.map(async page => {
      await page.waitForFunction(() => window.physicsProbe.snapshot?.game.lobbySpawn != null);
      return page.evaluate(() => window.physicsProbe.snapshot.game.lobbySpawn);
    }));
    const {paths, key, clear, blocked} = scenario(mapData, spawns);
    const door = {type: 'door', key, side: 1};
    await Promise.all([walk(host, a.id, paths[0]), walk(guest, b.id, paths[1])]);
    expect(await command(host, door)).toBe(true);
    await Promise.all(pages.map(page => page.waitForFunction(key =>
      window.physicsProbe.snapshot.game.doorsOpen.some(([id, side]) => id === key && side === 1), key)));
    await host.waitForTimeout(150); // server's deliberate 120 ms school interaction cooldown
    expect(await command(host, door)).toBe(true);

    // Drive the regular room protocol from independently connected browsers. The test
    // represents a desk by its accepted prop pose; it does not exercise mouse or Rapier input.
    expect(await command(host, furniture('grab', clear))).toBe(true);
    await itemState(pages, clear, a.id, 'push');
    expect(await command(host, furniture('hold', blocked))).toBe(true);
    const shoved = await itemState(pages, blocked, a.id, 'push');
    expect(shoved[0]).toEqual(shoved[1]);
    expect(await command(guest, furniture('grab', blocked))).toBe(false);
    expect(await command(guest, door)).toBe(false);
    expect(await command(host, door)).toBe(false);
    for (const page of pages) {
      expect(await page.evaluate(key => window.physicsProbe.snapshot.game.doorsOpen.some(([id]) => id === key), key)).toBe(false);
    }

    await host.evaluate(() => window.physicsProbe.socket.close());
    await itemState([guest], blocked, null, 'idle');
    expect(await command(guest, furniture('grab', blocked))).toBe(true);
    expect(await command(guest, furniture('hold', clear))).toBe(true);
    await itemState([guest], clear, b.id, 'push');
    expect(await command(guest, furniture('drop', clear))).toBe(true);
    await guest.waitForTimeout(150); // A denied door attempt also starts the 120ms interaction cooldown.
    expect(await command(guest, door)).toBe(true);
    await guest.waitForFunction(key => window.physicsProbe.snapshot.game.doorsOpen.some(([id]) => id === key), key);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});
