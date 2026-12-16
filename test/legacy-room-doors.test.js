import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {Box3, Matrix4, Vector3} from 'three';
import {readArenaMap} from '../tools/export_arena_collision.js';
import {loadMapCollision} from '../tools/check_map_geometry.js';
import {readSchoolInteractions, schoolInteractionsURL} from '../tools/school-map-cache.js';
import {fitLegacyDoors} from '../tools/legacy-room-doors.js';
import {roomDoorKeys} from '../doors.js';
import {createSchoolInteractions} from '../room-school.js';

test('Legacy diagonal authority follows indexed panels without eating neighbouring collisions', async () => {
  const {map, bytes} = await readArenaMap();
  const {doors, hit} = await loadMapCollision(bytes, {extended:true});
  const packed = JSON.parse(await readFile(new URL('../dist/'+schoolInteractionsURL(map),import.meta.url)));
  const source = readSchoolInteractions(packed, map);
  const unchanged = JSON.stringify(source);
  assert.equal(fitLegacyDoors({version:'unknown'},source,doors), source);
  const fitted = fitLegacyDoors(map,source,doors);
  assert.equal(JSON.stringify(source), unchanged);
  assert.deepEqual(fitted.covers, source.covers);
  assert.deepEqual(fitted.doors.map(d=>d.key), source.doors.map(d=>d.key));
  const hinges = roomDoorKeys(doors);
  const modified = fitted.doors.filter((row,i) => row !== source.doors[i]);
  assert.equal(modified.length,53);
  for (const row of modified) {
    const hinge = hinges.get(row.key);
    const panel = hinge.children.find(m=>/^(door_oak|kz_door_light|kz_door_wc)$/.test(m.material?.name));
    const world = new Matrix4().fromArray(row.matrix);
    const frame = world.clone().invert().multiply(panel.matrixWorld);
    const point = new Vector3();
    const box = new Box3(new Vector3(...row.min),new Vector3(...row.max));
    const {index, attributes} = panel.geometry;
    assert.ok(new Vector3().setFromMatrixPosition(world).distanceTo(hinge.getWorldPosition(point)) < 1e-6);
    assert.ok(box.getSize(point).z <= .075);
    for (let i=0;i<index.count;i++) {
      point.fromBufferAttribute(attributes.position,index.getX(i)).applyMatrix4(frame);
      assert.ok(box.containsPoint(point),'panel escaped its fitted solid');
    }
  }
  // A real, diagonal panel nearest the ordinary starting point. Prove both
  // sides of the door, not merely a command acknowledgment or an open bit.
  const spawn = new Vector3(...map.spawns.find(p=>p.id===map.defaultSpawnId).position);
  const distance = d => new Vector3(...d.center).distanceToSquared(spawn);
  const door = modified.sort((a,b)=>distance(a)-distance(b))[0];
  const world = new Matrix4().fromArray(door.matrix);
  const normal = new Vector3(0,0,1).transformDirection(world);
  const center = new Vector3(...door.center);
  const school = createSchoolInteractions(fitted,hit);
  for (const side of [-1,1]) {
    const game = {};
    const a = center.clone().addScaledVector(normal,1.34*side);
    const b = center.clone().addScaledVector(normal,-1.34*side);
    const player = {id:'a',socket:{},pose:[a.x,a.y-1,a.z,0]};
    const peers = new Map([[player.id,player]]);
    assert.equal(school.bodyMotionClear(game,a,b),false,'closed panel');
    assert.ok(school.command(game,player,{type:'door',key:door.key,side},1000,true,peers));
    assert.equal(school.bodyMotionClear(game,a,b),true,'clear aperture');
    const swung = world.clone().multiply(new Matrix4().makeRotationY(side*Math.PI/2));
    const across = z=>new Vector3(.4,1,z).applyMatrix4(swung);
    assert.equal(school.bodyMotionClear(game,across(-.2),across(.2)),false,'open leaf is still solid');
    const jamb = z=>new Vector3(door.max[0]+.04,1,z).applyMatrix4(world);
    assert.equal(school.bodyMotionClear(game,jamb(-.3),jamb(.3)),false,'jamb is still solid');
  }
});
