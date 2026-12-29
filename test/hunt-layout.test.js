import assert from 'node:assert/strict';
import test from 'node:test';
import {Group, Scene, Vector3} from 'three';
import {createHuntSession} from '../hunt.js';
import {findSchoolPanelSites, openPanelSites, pickSchoolPanels} from '../hunt-layout.js';
import {huntNights} from '../hunt-nights.js';
import panelSites from '../hunt-panel-sites.json' with {type:'json'};
import {soloHuntSchool} from '../tools/solo-hunt-school.mjs';

const ids = stations => stations.map(site => site.id).join('/');
const standing = node => node.position.clone().add(new Vector3(0, 1.62, 0));

for (const rc07 of [true, false]) {
  test((rc07 ? 'RC07' : 'Legacy') + ' Solo Hunt: 100 reproducible rematches, supported wall sockets, walkable routes', async t => {
    const {arena, cast, hit, sweep} = await soloHuntSchool(rc07);
    const sites = findSchoolPanelSites(arena, cast, sweep);
    const seen = new Set(), pairs = new Set(), checked = new Set();
    function walk(from, target) {
      let metres = 0, steps = 0;
      for (let node = from; node !== target.approach;) {
        assert.ok(++steps < arena.nodes.length);
        const next = target.toward(node);
        assert.ok(node.links.includes(next));
        const d = next.position.clone().sub(node.position);
        assert.ok(Math.abs(d.y) <= .24);
        assert.equal(sweep(standing(node), 1.62, d.x, d.y, d.z), 1);
        metres += d.length();
        node = next;
      }
      return metres;
    }
    let previous;
    for (let seed = 0; seed < 100; seed++) {
      const layout = pickSchoolPanels(sites, seed);
      assert.equal(layout.length, 3);
      const key = ids(layout);
      assert.equal(key, ids(pickSchoolPanels(sites, seed)));
      assert.notEqual(key, previous);
      seen.add(key);
      previous = key;
      const start = arena.first.position;
      const first = layout[0].approach.position.clone().sub(start);
      assert.ok(layout.some(s => s.approach.position.clone().sub(start).dot(first) < 0), 'at least two directions');
      for (const [i, site] of layout.entries()) {
        for (const other of layout.slice(i + 1)) {
          const pair = ids([site, other]);
          if (pairs.has(pair)) continue;
          assert.ok(site.position.distanceTo(other.position) >= 6);
          assert.ok(arena.route(site.approach, other.approach).length >= 16);
          walk(site.approach, other);
          walk(other.approach, site);
          pairs.add(pair);
        }
        if (checked.has(site.id)) continue;
        checked.add(site.id);
        assert.ok(site.mounted);
        const towardWall = new Vector3(-Math.sin(site.yaw), 0, -Math.cos(site.yaw));
        assert.ok(Math.abs(hit(site.position, towardWall, .15)?.distance - .10) < .002);
        const session = createHuntSession({scene: new Scene(), arena, layout, hit, headStart: 0,
          monitor: {root: new Group(), walk() {}, dispose() {}}});
        assert.equal(session.taskAt(standing(site.approach)), i, 'ordinary Solo use ray accepts the approach');
        session.dispose();
        const metres = walk(arena.first, site);
        if (i === 0) assert.ok(metres <= 14);
        assert.equal(site.toward(site.approach).position, site.position, 'the approach points at the panel');
      }
    }
    assert.ok(seen.size >= 5);
    // Off the certified paths the arrow leads back to them, never nowhere.
    const [site] = pickSchoolPanels(sites, 0), certified = sites[0].backtrack;
    let clear = 0, outside = 0;
    for (const node of arena.nodes) {
      let steps = 0, at = node;
      while (!certified.has(at)) {
        const next = site.toward(at);
        if (!next) break;
        assert.ok(at.links.includes(next) && ++steps < arena.nodes.length);
        if (at === node) {
          const d = next.position.clone().sub(at.position);
          outside++;
          if (sweep(standing(at), 1.62, d.x, d.y, d.z) === 1) clear++;
        }
        at = next;
      }
      if (!certified.has(at)) assert.equal(arena.route(node, arena.first).length, 0, 'only cut-off floor has no arrow');
    }
    assert.ok(outside > 0);
    t.diagnostic(`${clear} of ${outside} steps back to a path are wide enough for the whole body`);
    t.diagnostic(`${sites.length} valid sockets, ${checked.size} used, ${seen.size} distinct sets across 100 seeds`);
  });
}

test('Solo Hunt never silently turns fewer than three connected approaches into an easier round', () => {
  assert.throws(() => pickSchoolPanels([], 0), {code: 'HUNT_NO_LAYOUT'});
  const site = {position:new Vector3(), approach:{links:[]}};
  assert.throws(() => pickSchoolPanels([site,site,site], 0), {code: 'HUNT_NO_LAYOUT'});
});

test('ready panel places belong to one map only', async () => {
  const {map, arena} = await soloHuntSchool();
  assert.equal(openPanelSites(panelSites, {...map, version: 'other'}, arena, [0, 0]), null);
  assert.equal(openPanelSites(panelSites, map, {...arena, nodes: arena.nodes.slice(1)}, [0, 0]), null);
  assert.equal(openPanelSites(panelSites, map, arena, [0, 1]), null, 'a grid no night uses');
});

test('every night of the solo Hunt hangs its own panels, all reachable and usable', async () => {
  const {map, arena, cast, hit, sweep} = await soloHuntSchool();
  const places = new Set();
  for (const [night, {grid, panels}] of huntNights.entries()) {
    const sites = findSchoolPanelSites(arena, cast, sweep, grid);
    // The game reads the same places from a file instead of searching at the start of a round.
    const ready = openPanelSites(panelSites, map, arena, grid);
    assert.deepEqual(ready.map(site => [site.id, site.metres.toFixed(3)]), sites.map(site => [site.id, site.metres.toFixed(3)]),
      'run tools/build-hunt-sites.mjs');
    for (const seed of [0, 37, 71]) {
      const [a, b] = [ready, sites].map(list => pickSchoolPanels(list, seed, panels));
      assert.equal(ids(a), ids(b));
      for (const [i, site] of a.entries()) {
        assert.ok(site.position.distanceTo(b[i].position) < .001 && Math.abs(site.yaw - b[i].yaw) < .001);
        for (const node of arena.nodes) assert.equal(site.toward(node), b[i].toward(node) === undefined ? undefined
          : node === site.approach ? site.toward(node) : b[i].toward(node));
      }
    }
    // Whoever sees a panel can walk straight up to it: no sofa in between.
    for (const {id, position, yaw, approach} of sites) {
      const free = [0, -.5, .5].some(side => [.9, 1.2, 1.5].every(far => sweep.isClear(new Vector3(
        position.x + Math.sin(yaw) * far + Math.cos(yaw) * side, approach.position.y + 1.62,
        position.z + Math.cos(yaw) * far - Math.sin(yaw) * side), 1.62)));
      assert.ok(free, 'furniture in front of ' + id);
    }
    for (let seed = 0; seed < 100; seed++) {
      const layout = pickSchoolPanels(sites, seed, panels);
      assert.equal(layout.length, panels, 'night ' + (night + 1) + ', seed ' + seed);
      if (seed % 9) continue;
      for (const [i, site] of layout.entries()) {
        places.add(site.position.toArray().map(v => v.toFixed(1)).join());
        for (const other of layout.slice(i + 1)) assert.ok(site.position.distanceTo(other.position) >= 6);
        // The arrows lead from the start to every panel.
        let node = arena.first, steps = 0;
        while (node !== site.approach) { node = site.toward(node); assert.ok(node && ++steps < arena.nodes.length); }
      }
      if (seed) continue;
      const session = createHuntSession({scene: new Scene(), arena, layout, hit, headStart: 0, night: huntNights[night],
        monitor: {root: new Group(), walk() {}, dispose() {}}});
      for (const [i, site] of layout.entries()) assert.equal(session.taskAt(standing(site.approach)), i);
      session.dispose();
    }
  }
  assert.ok(places.size >= 40, 'different walls: ' + places.size);
});
