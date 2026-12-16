import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Raycaster, Scene, Vector3} from 'three';
import {createSchoolInteractions} from '../room-school.js';
import {clearCoverEntry, clearCoverExit, clearCoverPassage, createCoverIndex, findCoverSpots, nearestCover, prepareCoverSpots, releaseCoverSpots, setCoverDoor, waitForCoverRelease, confirmCoverRelease} from '../cover.js';

test('a locker offers one entry side, a reachable exit and a facing check', () => {
  const lockerMaterial = new MeshBasicMaterial();
  lockerMaterial.name = 'locker_door';
  // One locker door: thin along X, 1.2 m tall and 0.5 m wide.
  const locker = new Mesh(new BoxGeometry(.06, 1.2, .5), lockerMaterial);
  locker.position.set(1, .6, 0);
  const scene = new Mesh(new BoxGeometry(20, .2, 20), new MeshBasicMaterial());
  scene.position.y = -.1;
  const meshes = [locker, scene];
  meshes.forEach(mesh => mesh.updateMatrixWorld(true));

  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.62, 0);
  camera.lookAt(1, .6, 0);
  camera.updateMatrixWorld(true);

  const down = new Vector3(0, -1, 0);
  const hit = (position, direction) => direction.dot(down) > .9 && (position.y > -.1)
    ? {point: new Vector3(position.x, 0, position.z)}
    : null;

  const spots = findCoverSpots({meshes, camera, hit});
  assert.equal(spots.length, 1);
  const [spot] = spots;
  assert.equal(spot.type, 'locker');
  assert.ok(spot.inside.x > 1 && spot.inside.x < 1.3, 'camera moves behind the door face');
  assert.ok(spot.exit.x < .6 && spot.exit.x > .3, 'exit stands in front of the locker');
  assert.ok(Math.abs(spot.exit.y - 1.62) < .01);

  const ahead = new Vector3(1, 0, 0);
  assert.equal(nearestCover(spots, new Vector3(.45, 1.62, 0), ahead), spot);
  assert.equal(nearestCover(spots, new Vector3(.45, 1.62, 0), new Vector3(-1, 0, 0)), null, 'looking away does not offer cover');
  assert.equal(nearestCover(spots, new Vector3(3, 1.62, 0), new Vector3(-1, 0, 0)), null, 'the back of the locker is not an entry');
});

test('blocked locker exits stay occupied and nearby exits require the same floor', () => {
  const spot = {exit: new Vector3(0, 4.62, 0), yaw: 0};
  const floor = origin => ({point: new Vector3(origin.x, 3, origin.z)});
  assert.equal(nearestCover([spot], new Vector3(0, 1.62, 0)), null);
  assert.equal(clearCoverExit(spot, (origin, dir) => dir.y < 0 ? floor(origin) : {distance: .08}), null);
  const clear = clearCoverExit(spot, (origin, dir) => dir.y < 0 ? floor(origin) :
    origin.z < .31 ? {distance: .08} : null);
  assert.ok(Math.abs(clear.z - .32) < .001);
});

test('a rotated locker opens its real leaf and shell, then restores the packed geometry', () => {
  const scene = new Scene();
  const front = new Vector3(Math.SQRT1_2, 0, Math.SQRT1_2);
  const shellMaterial = new MeshBasicMaterial({side: DoubleSide});
  shellMaterial.name = 'locker_steel';
  const leafMaterial = new MeshBasicMaterial({side: DoubleSide});
  leafMaterial.name = 'locker_door';
  leafMaterial.onBeforeCompile = shader => { shader.baked = true; };
  leafMaterial.customProgramCacheKey = () => 'school-bake';
  const originalTint = leafMaterial.color.getHex();
  const shell = new Mesh(new BoxGeometry(.4, 1.83, .5), shellMaterial);
  shell.position.setY(.915).addScaledVector(front, -.25);
  const leaf = new Mesh(new PlaneGeometry(.375, 1.75), leafMaterial);
  leaf.geometry.setAttribute('color', new Float32BufferAttribute(Array(4).fill([.4, .5, .6]).flat(), 3));
  leafMaterial.vertexColors = true;
  leaf.position.y = .915;
  shell.rotation.y = leaf.rotation.y = Math.PI / 4;
  const floor = new Mesh(new BoxGeometry(4, .2, 4), new MeshBasicMaterial());
  floor.position.y = -.1;
  const meshes = [shell, leaf, floor];
  scene.add(...meshes);
  const camera = new PerspectiveCamera();
  camera.position.setY(1.62).addScaledVector(front, .8);
  scene.updateMatrixWorld(true);
  const ray = new Raycaster();
  const hit = (point, direction, distance) => {
    ray.set(point, direction);
    ray.far = distance;
    return ray.intersectObjects(meshes, false)[0];
  };
  const [spot] = findCoverSpots({meshes, camera, hit, scene});
  const original = [shell.geometry, leaf.geometry];
  assert.ok(Math.abs(spot.dimensions.depth - .5) < .01);
  assert.ok(spot.outward.dot(front) > .999);
  assert.ok(clearCoverEntry(spot, camera.position, hit));
  assert.equal(clearCoverPassage(spot, hit), false);

  const physicsDoors = new Map();
  prepareCoverSpots([spot], physicsDoors);
  assert.equal(physicsDoors.size, 1);
  const [replacement] = physicsDoors.keys();
  const shader = {};
  replacement.material.onBeforeCompile(shader);
  assert.equal(shader.baked, true);
  assert.equal(replacement.material.customProgramCacheKey(), 'school-bake');
  assert.equal(replacement.material.color.getHex(), originalTint);
  assert.equal(replacement.material.vertexColors, true);
  assert.ok(replacement.geometry.getAttribute('uv'));
  assert.ok(replacement.geometry.getAttribute('normal'));
  assert.ok(Math.abs(replacement.geometry.getAttribute('color').getX(0) - .4) < .0001);
  setCoverDoor(spot, 1);
  assert.equal(hit(spot.threshold, front.clone().negate(), 1).object, shell);
  assert.equal(clearCoverPassage(spot, hit), true);
  const obstacle = new Mesh(new BoxGeometry(.2, .7, .2), shellMaterial);
  obstacle.position.copy(spot.threshold).setY(.35);
  scene.add(obstacle);
  scene.updateMatrixWorld(true);
  meshes.push(obstacle);
  assert.equal(clearCoverPassage(spot, hit), false);
  meshes.pop();
  obstacle.removeFromParent();
  assert.ok(clearCoverExit(spot, hit));
  setCoverDoor(spot, 0);
  assert.equal(clearCoverPassage(spot, hit), false);
  assert.ok(hit(spot.inside.clone().setY(1.35), front, .4));
  const slotCenter = leaf.position.y - .875 + 1.75 * .664;
  assert.equal(hit(spot.inside.clone().setY(slotCenter), front, .4), undefined);

  releaseCoverSpots([spot]);
  assert.deepEqual([shell.geometry, leaf.geometry], original);
  assert.equal(meshes.length, 3);
  assert.equal(scene.children.length, 3);
});

test('the cover index retains every locker and queries only the current floor and vicinity', () => {
  const spots = Array.from({length: 75}, (_, i) => ({
    id: 'locker:' + i,
    threshold: new Vector3((i % 25) * 2, Math.floor(i / 25) * 3.6, 0),
  }));
  const index = createCoverIndex(spots);
  assert.equal(index.get('locker:74'), spots[74]);
  assert.deepEqual(index.near(new Vector3(4, 3.6, 0), 1.8), [spots[27]]);
});

test('room exit waits for the private release, remains occupied on refusal and can retry', () => {
  const id = 'locker:confirm';
  const room = createSchoolInteractions({covers:[{id, entry:[0,1.62,0], threshold:[0,1,1]}]}, (p,d) => {
    if (d.y === -1) return {point:new Vector3(p.x,0,p.z)};
    if (d.y === 1 && p.z < -.3) return {distance:.6}; // low overhang known to the server
    return null;
  });
  const game = {}, player = {id:'a', pose:[0,0,-.1,0]};
  assert.equal(room.command(game,player,{type:'cover-enter',key:id},1000,true),true);
  const attempt = z => ({leaving:true, outside:new Vector3(0,1.62,z)});
  const blocked = attempt(-.65);
  let sent = 0;
  const dispatch = (motion, now) => waitForCoverRelease(motion,now,() => {
    sent++;
    room.command(game,player,{type:'cover-leave',key:id,feet:[0,0,motion.outside.z]},now,true);
    return true; // send succeeded independent of authority decision
  });
  const confirm = (motion,now) => confirmCoverRelease(motion,room.forPlayer(game,player,now).myCover,player.pose);
  assert.equal(dispatch(blocked,2000),true);
  assert.equal(dispatch(blocked,2100),true);
  assert.equal(confirm(blocked,2120),false);
  assert.equal(dispatch(blocked,3500),false);
  assert.equal(sent,1);
  assert.equal(room.ownCover(game,player.id),id);
  assert.equal(blocked.released,undefined);
  const retry = attempt(-.06);
  assert.equal(dispatch(retry,3700),true);
  assert.equal(sent,2);
  assert.equal(confirmCoverRelease(retry,undefined,player.pose),false,'missing status is not acceptance');
  assert.equal(confirmCoverRelease(retry,null,[5,0,5,0]),false,'a forced spawn is not an exit');
  assert.equal(confirm(retry,3750),true);
  assert.equal(retry.released,true);
  assert.equal(room.ownCover(game,player.id),undefined);
  assert.equal(waitForCoverRelease(attempt(-.1),4000,()=>false),false,'failed send is immediately retryable');
});
