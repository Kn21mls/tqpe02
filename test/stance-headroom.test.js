import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {MathUtils, Vector3} from 'three';
import {createHeadroomProbe} from '../stance-headroom.js';
import {loadMapCollision} from '../tools/check_map_geometry.js';

const up = new Vector3(0,1,0);

test('stance limits a rise by the nearest of the five probes without changing jump or step rejection', () => {
  const positions = [];
  const p = new Vector3(10,.92,15);
  const probe = createHeadroomProbe(new Vector3(), up, .30, (from, dir, far) => {
    positions.push([from.x,from.y,from.z,dir.y,far]);
    const distance = from.x === 10 ? .52 : from.x > 10 ? .20 : .40;
    return distance <= far ? {distance} : null;
  });
  assert.equal(probe.clear(p,.5,.2,-.1),false);
  assert.deepEqual(positions,[[10.2,.92,14.9,1,.62]]);
  positions.length = 0;
  assert.ok(Math.abs(probe.stanceStep(p,.5)-.07999) < 1e-10);
  assert.equal(positions.length,5);
  assert.deepEqual(p.toArray(),[10,.92,15]);
  assert.equal(probe.stanceStep(p,.05),.05,'unblocked upward motion uses its full requested step');
  positions.length = 0;
  assert.equal(probe.stanceStep(p,-.15),-.15,'lowering never needs a ceiling check');
  assert.equal(probe.stanceStep(p,.0005),0,'old convergence tolerance is retained');
  assert.equal(positions.length,0);
  const malformed = createHeadroomProbe(new Vector3(),up,.3,()=>({distance:NaN}));
  assert.equal(malformed.clear(p,.1),false);
  assert.equal(malformed.stanceStep(p,.1),0);
});

test('actual packed stair overhang holds the same safe eye height at 20, 60 and 120 Hz', async t => {
  const dist = new URL('../dist/',import.meta.url);
  const map = JSON.parse(await readFile(new URL('school-map.json',dist),'utf8'));
  if (map.geometry.sha256 !== 'd61c2ff1fe8ce791fad3e165a74e39bf0a0a3c1cb1df8f81c4e3c0f63e8d0e66') {
    t.skip('Stair coordinates are only verified on the previous map; reauthor them for this export.');
    return;
  }
  const {hit} = await loadMapCollision(await readFile(new URL(map.geometry.url,dist)), {extended:true});
  const probe = createHeadroomProbe(new Vector3(),up,.30,hit);
  const down = new Vector3(0,-1,0);
  function standAt(x,z,dt,legacy=false){
    const p = new Vector3(x,2.74,z);
    const floor = hit(p,down,2.5).point.y;
    let eye=.92;
    p.y = floor+eye;
    for (let t=0;t<1.8;t+=dt) {
      const step = MathUtils.damp(eye,1.62,14,dt)-eye;
      if (step <= .001) continue;
      const rise = legacy ? (probe.clear(p,step) ? step : 0) : probe.stanceStep(p,step);
      eye+=rise; p.y+=rise;
      assert.ok(Math.abs(p.y-eye-floor) < 1e-10,'feet anchor does not move');
    }
    return eye;
  }
  for (const [x,z] of [[86,30.8],[88.85,33.05]]) {
    const old = [20,60,120].map(hz=>standAt(x,z,1/hz,true));
    const now = [20,60,120].map(hz=>standAt(x,z,1/hz));
    assert.ok(Math.max(...old)-Math.min(...old)>.29,old.toString());
    for(const eye of now) {
      assert.ok(Math.abs(eye-1.23)<.003,now.toString());
      assert.ok(eye < 1.62-.08,'locomotion remains crouched');
    }
    assert.ok(Math.max(...now)-Math.min(...now)<.001,now.toString());
    console.log({actualMap:[x,z],old,now});
  }
});
