import assert from 'node:assert/strict';
import test from 'node:test';
import {Vector3} from 'three';
import {loadArenaNavigation, makeArenaNavigation, navigationURL, readArenaNavigation} from '../arena-navigation.js';
import {createNavigationArena} from '../hunt-arena.js';

const map = {version: '1'.repeat(64), geometry: {sha256: '2'.repeat(64)}};
const first = new Vector3(3, 4, 12);
const hit = () => null;
function fixture() {
  const nodes = [0, 1, 2, 3].map(x => ({x, z: 0, position: first.clone().add(new Vector3(.5 * x, 0, 0)), links: []}));
  nodes.forEach((node, i) => {
    if (i) node.links.push(nodes[i - 1]);
    if (i < 3) node.links.push(nodes[i + 1]);
  });
  const source = createNavigationArena(first, nodes, nodes[0], nodes[3], nodes.slice(1), hit);
  return makeArenaNavigation(map, source, first);
}

test('precomputed navigation preserves graph order, route, boundaries and live clearStep', () => {
  const data = fixture();
  let probes = 0;
  const arena = readArenaNavigation(data, map, () => { probes++; return true; });
  assert.deepEqual(makeArenaNavigation(map, arena, first), data);
  assert.deepEqual(arena.route(arena.first, arena.hunterStart).map(node => node.x), [1, 2, 3]);
  assert.equal(arena.nearestNode(arena.hunterStart.position), arena.hunterStart);
  assert.equal(arena.contains(3.5, 12, 4), true);
  assert.equal(arena.contains(3.5, 12, 7), false);
  assert.equal(arena.clearStep(arena.first.position, arena.nodes[1].position), false);
  assert.ok(probes > 0, 'the sidecar never replaces live collision checks');
});

test('a stale, malformed, or disconnected graph fails closed', () => {
  for (const mutate of [
    data => { data.version = 'old'; }, data => { data.geometrySha256 = 'stale'; },
    data => { data.format = -1; }, data => { data.nodes[1][2]++; },
    data => { data.links[1] = []; }, data => { data.links[0] = [1, 1]; },
    data => { data.links[0] = [400]; }, data => { data.links = [[], [2], [1, 3], [2]]; },
    data => { data.tasks = [1, 1, 2]; },
  ]) {
    const data = fixture();
    mutate(data);
    assert.throws(() => readArenaNavigation(data, map, hit), /Invalid school navigation/);
  }
});

test('a keyed cache miss, timeout or invalid data allows normal graph construction', async () => {
  const good = async url => {
    assert.equal(url, 'maps/nav-v1-' + map.version + '.json');
    return {ok: true, json: async () => fixture()};
  };
  assert.equal(navigationURL(map), 'maps/nav-v1-' + map.version + '.json');
  assert.equal((await loadArenaNavigation(map, hit, {fetchAsset: good})).nodes.length, 4);
  assert.equal(await loadArenaNavigation(map, hit, {fetchAsset: async () => ({ok: false})}), null);
  assert.equal(await loadArenaNavigation(map, hit, {fetchAsset: async () => ({ok: true, json: async () => ({})})}), null);
  const abort = (url, {signal}) => new Promise((resolve, reject) =>
    signal.addEventListener('abort', () => reject(new Error('timeout')), {once: true}));
  assert.equal(await loadArenaNavigation(map, hit, {fetchAsset: abort, timeout: 1}), null);
});

test('current multiplayer and Solo do not share navigation sidecars', async () => {
  const path = 'maps/nav-network-v1-' + map.version + '.json';
  assert.equal(navigationURL(map, {currentRoom: true}), path);
  const requests = [];
  const result = await loadArenaNavigation(map, hit, {
    currentRoom: true,
    fetchAsset: async url => { requests.push(url); return {ok: false}; },
  });
  assert.equal(result, null);
  assert.deepEqual(requests, [path]);
});
