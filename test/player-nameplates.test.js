import test from 'node:test';
import assert from 'node:assert/strict';
import {BackSide, Mesh, MeshBasicMaterial, BoxGeometry, PerspectiveCamera, Raycaster, Vector3} from 'three';
import {createPlayerNameplates, mayShowName} from '../player-nameplates.js';
import {poseDown} from '../room-snapshots.js';

const student = {id: 'peer', name: '<b>Player</b>', role: 'student', team: 'blue', pose: [0, 0, -4, 0]};
const waiting = {phase: 'wait'};
const round = {phase: 'round', role: 'student', team: 'blue'};

test('names are restricted to social lobbies and allies, and never reveal hidden peers', () => {
  assert.equal(mayShowName('chaos', waiting, 'self', student), true);
  assert.equal(mayShowName('chaos', round, 'self', student), true);
  assert.equal(mayShowName('hunt', round, 'self', student), true);
  for (const [mode, game, peer] of [
    ['seek', waiting, student], ['unknown', round, student], ['hunt', waiting, student],
    ['chaos', {...round, role: 'monitor'}, student], ['hunt', {...round, role: 'monitor'}, student],
    ['chaos', round, {...student, team: 'red'}], ['hunt', round, {...student, role: 'monitor'}],
    ['hunt', round, {...student, role: 'mimic'}], ['hunt', round, {...student, pose: null}],
    ['hunt', round, {...student, body: poseDown}], ['hunt', round, {...student, id: 'self'}],
    ['hunt', {...round, caught: ['self']}, student], ['hunt', {...round, caught: ['peer']}, student],
    ['hunt', {...round, myCover: 'locker'}, student],
  ]) assert.equal(mayShowName(mode, game, 'self', peer), false, JSON.stringify([mode, game, peer]));
});

function element() {
  return {style: {}, children: [], textContent: '', hidden: false, setAttribute() {},
    append(node) { this.children.push(node); node.parent = this; },
    remove() { this.parent.children.splice(this.parent.children.indexOf(this), 1); }};
}

test('label uses literal text, is clipped to range and line of sight, and is dropped when pose disappears', () => {
  const container = Object.assign(element(), {ownerDocument: {createElement: element}});
  const camera = new PerspectiveCamera(70, 1, .1, 100);
  camera.position.set(0, 1.6, 0);
  const feet = new Vector3(0, 0, -4);
  const wall = new Mesh(new BoxGeometry(2, 3, .1), new MeshBasicMaterial());
  wall.position.set(0, 1, -2);
  wall.updateMatrixWorld();
  const ray = new Raycaster();
  let wallPresent = false;
  const nameplates = createPlayerNameplates(container, (from, direction, distance) => {
    ray.set(from, direction);
    ray.far = distance;
    return wallPresent && ray.intersectObject(wall)[0];
  });
  assert.equal(nameplates.sync([student], 'chaos', waiting, 'self'), true);
  assert.equal(nameplates.sync([student], 'chaos', waiting, 'self'), false);
  const [layer] = container.children;
  const [label] = layer.children;
  assert.equal(label.textContent, '<b>Player</b>');
  nameplates.render(camera, () => feet);
  assert.equal(label.hidden, false);
  wallPresent = true;
  nameplates.render(camera, () => feet);
  assert.equal(label.hidden, true);
  // A single-sided plane facing away must still occlude from its back.
  wall.material.side = BackSide;
  wall.geometry.setDrawRange(24, 6); // front-facing +Z face only
  nameplates.render(camera, () => feet);
  assert.equal(label.hidden, true);
  wallPresent = false;
  feet.z = -10;
  nameplates.render(camera, () => feet);
  assert.equal(label.hidden, true);
  feet.z = 4;
  nameplates.render(camera, () => feet);
  assert.equal(label.hidden, true);
  nameplates.render(camera, () => null);
  assert.equal(label.hidden, true);
  nameplates.sync([{...student, pose: null}], 'chaos', waiting, 'self');
  assert.equal(layer.children.length, 0);
  nameplates.dispose();
  assert.equal(container.children.length, 0);
  wall.geometry.dispose();
  wall.material.dispose();
});
