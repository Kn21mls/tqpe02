import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, PerspectiveCamera} from 'three';
import {linkFirstView} from '../first-view.js';

const spawn = {position: [0, 1.6, 0], direction: [0, 0, -1]};
function school() {
  const model = new Group(), box = new BoxGeometry(), wall = new MeshBasicMaterial(), lamp = new MeshBasicMaterial();
  const put = (mesh, x, y, z) => { mesh.position.set(x, y, z); model.add(mesh); return mesh; };
  const parts = {
    wall: put(new Mesh(box, wall), 0, 1.6, -5), sameWall: put(new Mesh(box, wall), 1, 1.6, -6),
    crowd: put(new InstancedMesh(box, wall, 2), 0, 1.6, -7), behind: put(new Mesh(box, lamp), 0, 1.6, 9),
  };
  model.updateMatrixWorld(true);
  return {model, parts, lamp, box, put};
}

test('hands over one mesh per shader of the first view, together and without moving it', () => {
  const {model, parts} = school(), calls = [];
  const count = linkFirstView(model, new PerspectiveCamera(70, 2, .1, 100), spawn,
    (batch, view) => calls.push([batch.children.slice(), view.position.toArray()]));
  assert.equal(count, 2);
  assert.deepEqual(calls, [[[parts.wall, parts.crowd], spawn.position]], 'one call: the driver gets them all at once');
  assert.equal(parts.wall.parent, model);
  assert.equal(model.children.length, 4);
});

test('says nothing to the driver when nothing is in view', () => {
  const {model} = school();
  model.children.forEach(mesh => { mesh.visible = false; });
  assert.equal(linkFirstView(model, new PerspectiveCamera(), spawn, () => assert.fail('no batch')), 0);
});
