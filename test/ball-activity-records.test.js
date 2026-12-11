import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene} from 'three';
import {createSchoolPhysics, preparePhysics} from '../school-physics.js';
import {createBallActivityRecords} from '../ball-activity-records.js';

function storage() {
  const values = new Map();
  return {getItem: key => values.get(key), setItem: (key, value) => values.set(key, value)};
}

test('actual Rapier Bottle Flip and wall tennis results cannot downgrade a shared personal best', async () => {
  await preparePhysics();
  const local = storage();
  const tabs = [createBallActivityRecords(() => local), createBallActivityRecords(() => local)];
  function sandbox(records) {
    const scene = new Scene(), camera = new PerspectiveCamera(), ray = new Raycaster();
    camera.position.set(0, 1.62, 0);
    camera.updateMatrixWorld(true);
    const material = new MeshBasicMaterial();
    const floor = new Mesh(new BoxGeometry(18, .2, 18), material);
    floor.position.y = -.1;
    const wall = new Mesh(new BoxGeometry(6, 4, .1), material);
    wall.position.set(0, 2, -2.2);
    scene.add(floor, wall);
    scene.updateMatrixWorld(true);
    const main = [floor, wall];
    let bottle, tennis;
    const physics = createSchoolPhysics({scene, meshes: main, doors: new Map(), camera,
      hit(p, d, far) { ray.set(p, d); ray.far = far; return ray.intersectObjects(main, false)[0]; },
      onBottleFlip(event) { bottle = event; if (event.outcome === 'landed') records.bottle.note(event.streak); },
      onTennis(event) { tennis = event; if (event.phase === 'returned') records.tennis.note(event.streak); },
    });
    function aim(x, y, z) {
      camera.lookAt(x, y, z);
      camera.updateMatrixWorld(true);
    }
    function toss(ms) { assert.equal(physics.charge(0), true); physics.throw(ms); }
    const step = () => physics.update(1 / 60, 1.62);
    return {
      flip(score) {
        aim(score % 2 ? 1 : -1, 1.62, 0);
        assert.equal(physics.equip('bottle'), true);
        toss(240);
        for (let i = 0; i < 400 && bottle?.streak !== score; i++) step();
        assert.equal(bottle?.outcome, 'landed');
        assert.equal(bottle.streak, score);
      },
      rally(count) {
        aim(0, 1.62, -2.2);
        assert.equal(physics.equip('tennis'), true);
        const ball = scene.children.at(-1);
        for (let n = 1; n <= count; n++) {
          toss(800);
          for (let i = 0; i < 80 && tennis?.streak < n; i++) step();
          assert.deepEqual(tennis, {phase: 'returned', streak: n});
          if (n === count) break;
          for (let i = 0; i < 15; i++) step();
          aim(...ball.position.toArray());
          assert.equal(physics.grab(false), true);
          aim(0, 1.62, -2.2);
        }
      },
      dispose() { physics.dispose(); floor.geometry.dispose(); wall.geometry.dispose(); material.dispose(); },
    };
  }
  const first = sandbox(tabs[0]), stale = sandbox(tabs[1]);
  try {
    first.rally(2);
    first.flip(1);
    first.flip(2);
    assert.equal(local.getItem('nis-wall-tennis-best'), '2');
    assert.equal(local.getItem('nis-bottle-flip-best'), '2');
    stale.rally(1);
    stale.flip(1);
    assert.equal(local.getItem('nis-wall-tennis-best'), '2');
    assert.equal(local.getItem('nis-bottle-flip-best'), '2');
    assert.equal(tabs[1].tennis.best, 2);
    assert.equal(tabs[1].bottle.best, 2);
  } finally { first.dispose(); stale.dispose(); }
});

test('legacy keys remain independent, invalid values are ignored, unavailable storage still records in-session', () => {
  const local = storage();
  local.setItem('nis-wall-tennis-best', '1000');
  local.setItem('nis-bottle-flip-best', '14');
  const records = createBallActivityRecords(() => local);
  assert.equal(records.tennis.best, 0);
  assert.equal(records.bottle.best, 14);
  records.tennis.note(3);
  records.bottle.note(2);
  assert.equal(local.getItem('nis-wall-tennis-best'), '3');
  assert.equal(local.getItem('nis-bottle-flip-best'), '14');
  const denied = createBallActivityRecords(() => { throw Error('storage unavailable'); });
  denied.bottle.note(4);
  denied.tennis.note(1001);
  assert.equal(denied.bottle.best, 4);
  assert.equal(denied.tennis.best, 0);
});
