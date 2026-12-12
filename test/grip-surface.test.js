import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3} from 'three';
import {createGripSurfaceProbe} from '../grip-surface.js';

const right = new Vector3(1, 0, 0), forward = new Vector3(0, 0, 1);
function slab(width, x = 0, z = 0) {
  const mesh = new Mesh(new BoxGeometry(width, .4, .2), new MeshBasicMaterial());
  mesh.position.set(x, 0, z);
  mesh.updateMatrixWorld(true);
  return mesh;
}

test('a brace follows the real topological surface rather than hanging past an edge', () => {
  const probe = createGripSurfaceProbe(), surface = slab(.56);
  const normals = {left: null, right: null};
  const both = probe([surface], new Vector3(0, 0, .1), forward, right, null, normals);
  assert.deepEqual(normals.left.toArray(), [0, 0, 1]);
  assert.deepEqual(normals.right.toArray(), [0, 0, 1]);
  assert.ok(both.left.distanceTo(new Vector3(.18, 0, .1)) < .00001);
  assert.ok(both.right.distanceTo(new Vector3(-.18, 0, .1)) < .00001);
  const edge = probe([surface], new Vector3(.25, 0, .1), forward, right);
  assert.equal(edge.left, null, 'do not pose a hand into empty space past the edge');
  assert.ok(edge.right.distanceTo(new Vector3(.07, 0, .1)) < .00001);
});

test('a brace will not reach through a closer, misaligned furniture part', () => {
  const probe = createGripSurfaceProbe(), surface = slab(.56);
  const rim = new Mesh(new PlaneGeometry(.26, .62), new MeshBasicMaterial());
  rim.position.set(.15, 0, .16);
  rim.rotation.x = 1.12;
  rim.updateMatrixWorld(true);
  const brace = probe([surface, rim], new Vector3(0, 0, .1), forward, right);
  assert.equal(brace.left, null, 'never skip the frontmost obstructing part to place hands behind it');
  assert.ok(brace.right);
});
