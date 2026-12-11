// Source-side LAN authority diagnostic for the pinned real school GLB.
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {createSchoolInteractions} from '../room-school.js';
import {prepareSourceArena} from './export_arena_collision.js';

const {map, hit, interactions} = await prepareSourceArena();
assert.equal(map.geometry.sha256,
  'd61c2ff1fe8ce791fad3e165a74e39bf0a0a3c1cb1df8f81c4e3c0f63e8d0e66',
  'the fixture coordinates belong only to this authored GLB');
const room = createSchoolInteractions(interactions, hit);
const centre = new Vector3(65.3046875,4,28.5380859375);
const propId = 'leather_red#s0jka1';
const dirs = [[1,0],[-1,0],[0,1],[0,-1]];
for (const [x,z] of dirs) {
  const axis = new Vector3(x,0,z);
  for (const metres of [.07,.14,.21,.28,.35]) {
    const to = centre.clone().addScaledVector(axis,metres);
    assert.equal(room.propMotionClear({},centre,to),false,'old guard hit baked furniture');
    assert.equal(room.propMotionClear({},centre,to,'leather_red#wrong'),false,'wrong id cannot pass');
    assert.equal(room.propMotionClear({},centre,to,propId),true,'only exact own baked face can be skipped');
  }
}
const otherSofa = hit(centre,new Vector3(1,0,0),7,propId);
assert.equal(otherSofa?.object?.name,'mesh_11_89','neighbouring sofa in same source mesh remains solid');
assert.ok(otherSofa.distance > 2 && otherSofa.distance < 3);
const locker = hit(centre,new Vector3(-1,0,0),7,propId);
assert.equal(locker?.object?.material?.name,'locker_steel');
assert.ok(locker.distance > 4 && locker.distance < 5);
console.log('20/20 cardinal source rays clear only own sofa faces; real locker and same-mesh neighbouring sofa remain solid.');
