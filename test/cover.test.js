import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3} from 'three';
import {clearCoverExit, findCoverSpots, nearestCover} from '../cover.js';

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
