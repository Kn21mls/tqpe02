import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {Vector3} from 'three';
import {DoorSwings,installDoors,pairedRoomLeaf,roomDoorKeys,syncSchoolDoorAngles} from '../doors.js';
import {createSchoolInteractions} from '../room-school.js';
import {loadMapScene} from '../tools/check_map_geometry.js';

test('only the fitted RC07 atrium double leaf opens in mirrored unison from either side', async()=>{
  const bytes = Buffer.concat([0,1].map(i=>readFileSync(new URL('../preview-assets/room-305/school.glb.part'+i,import.meta.url))));
  const scene = await loadMapScene(bytes);
  const doors=installDoors(scene,{extended:true,room305:true});
  const all=[...new Set(doors.values())];
  const pair=all.filter(door=>pairedRoomLeaf(door));
  assert.equal(roomDoorKeys(doors).size,89);
  assert.equal(pair.length,2);
  const [a,b]=pair;
  assert.equal(pairedRoomLeaf(a),b);assert.equal(pairedRoomLeaf(b),a);
  for(const [lead,other,side] of [[a,b,1],[b,a,-1]]){
    const swings=new DoorSwings();
    swings.toggle(lead,side);
    assert.equal(swings.moving.size,2);
    swings.update(1,false,()=>false);
    assert.equal(lead.rotation.y,side*Math.PI/2);
    assert.equal(other.rotation.y,-side*Math.PI/2);
    const far = [lead,other].map(leaf=>leaf.localToWorld(leaf.userData.leafBounds.getCenter(new Vector3())));
    const pivots = [lead,other].map(leaf=>leaf.getWorldPosition(new Vector3()));
    assert.ok(far[0].sub(pivots[0]).normalize().dot(far[1].sub(pivots[1]).normalize())>.98);
    swings.toggle(lead,side);
    swings.update(1,false,()=>false);
    assert.equal(lead.rotation.y,0);assert.equal(other.rotation.y,0);
  }
});

test('RC07 skips a close packet but reconciles the new signed target on both leaves', async () => {
  const bytes = Buffer.concat([0,1].map(i=>readFileSync(new URL('../preview-assets/room-305/school.glb.part'+i,import.meta.url))));
  const scene = await loadMapScene(bytes);
  const keys = roomDoorKeys(installDoors(scene,{extended:true,room305:true}));
  const pair = [...keys].filter(([,hinge]) => pairedRoomLeaf(hinge));
  const [[key,a],[other,b]] = pair;
  const layout = pair.map(([id,hinge]) => {
    const box = hinge.userData.leafBounds;
    return {key:id, pair:id === key ? other : key, matrix:hinge.matrixWorld.toArray(),
      center:hinge.localToWorld(box.getCenter(new Vector3())).toArray(), min:box.min.toArray(), max:box.max.toArray()};
  });
  const school = createSchoolInteractions({covers:[], doors:layout}, () => false);
  const game = {}, swings = new DoorSwings();
  const players = [1,-1].map(side => ({pose:[...a.localToWorld(new Vector3(a.userData.leafBounds.max.x*.5,0,side*.9)).toArray(),0]}));
  const toggle = (who, side, time) => assert.equal(school.command(game,players[who],{type:'door', key, side},time,true),true);
  let state;
  const sync = () => { state = syncSchoolDoorAngles(keys, swings, state, school.snapshot(game).doorsOpen); };
  const check = side => assert.deepEqual([a.rotation.y,b.rotation.y],side ? [side*Math.PI/2,-side*Math.PI/2] : [0,0]);
  toggle(0,1,1000); sync(); check(1);
  assert.equal(swings.moving.size,0, 'initial state applies immediately');
  toggle(0,1,1400); // Intentional gap: no client packet here.
  toggle(1,-1,1410); sync();
  assert.equal(swings.moving.size,2);
  swings.update(.2,false);
  const swing = swings.moving.get(a);
  sync();
  assert.equal(swings.moving.get(a),swing,'identical pose must not restart interpolation');
  swings.update(1,false); check(-1);
  for (let i=0; i<20; i++) {
    const time = 2000 + i*500;
    toggle(0,1,time); sync(); swings.update(1,false); check(0);
    const side = i % 2 ? -1 : 1;
    toggle(i%2,side,time+250); sync(); swings.update(1,false); check(side);
  }
  school.reset(game); sync(); swings.update(1,true); check(0);
});
