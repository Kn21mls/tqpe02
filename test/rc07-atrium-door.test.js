import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {Vector3} from 'three';
import {DoorSwings,installDoors,pairedRoomLeaf,roomDoorKeys} from '../doors.js';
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
