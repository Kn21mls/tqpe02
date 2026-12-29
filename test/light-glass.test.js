import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, DoubleSide, Group, InstancedMesh, Mesh, MeshPhysicalMaterial, MeshStandardMaterial} from 'three';
import {createLightGlass, paneOpacity, useLightGlass} from '../light-glass.js';

const glass = (name, options) => new MeshPhysicalMaterial({name, side: DoubleSide, roughness: .15, transmission: 1, ...options});

test('only High in a solo game keeps refracting glass; a shared round looks the same for everyone', () => {
  for (const quality of ['potato', 'low', 'adaptive', 'medium']) assert.equal(useLightGlass(quality), true);
  assert.equal(useLightGlass('high'), false);
  assert.equal(useLightGlass('high', true), true);
});

test('milky, coloured and dark panes hide more than clear ones', () => {
  const clear = paneOpacity(glass('clear')), ribbed = paneOpacity(glass('ribbed', {transmission: .66}));
  const satin = paneOpacity(glass('satin', {transmission: .86, roughness: 1})), dark = paneOpacity(glass('dark', {color: 0x797571}));
  const water = paneOpacity(glass('water', {transmission: .38, color: 0x6e9bc0}));
  assert.ok(clear > 0 && clear < .1);
  for (const value of [ribbed, satin, dark, water]) assert.ok(value > clear * 2 && value <= .75);
});

test('a window to the street stays black at night', () => {
  const pane = glass('window_glass.001', {color: 0xf7fcfd}), model = new Group();
  model.add(new Mesh(new BoxGeometry(), pane));
  const panes = createLightGlass(model);
  panes.setEnabled(true);
  assert.ok(pane.opacity > .9 && pane.color.r < .01);
  panes.setEnabled(false);
  assert.equal(pane.color.getHex(), 0xf7fcfd);
});

test('no pane asks for a second pass, and every original comes back', () => {
  const shared = glass('door_glass'), wall = new MeshStandardMaterial({name: 'wall'}), geometry = new BoxGeometry();
  const model = new Group();
  model.add(new Mesh(geometry, shared), new InstancedMesh(geometry, shared, 3), new Mesh(geometry, wall),
    new Mesh(geometry, glass('water', {transmission: .38, opacity: .9})));
  const panes = createLightGlass(model);
  assert.equal(panes.count, 2);
  const look = () => model.children.map(({material:m}) => [m.transmission, m.transparent, m.depthWrite, m.forceSinglePass, m.opacity]);
  const before = look();
  panes.setEnabled(true);
  for (const {material} of model.children) assert.ok(!(material.transmission > 0));
  assert.equal(wall.transparent, false);
  assert.equal(shared.transparent, true);
  assert.equal(shared.depthWrite, false);
  const {version} = shared;
  panes.setEnabled(true);
  assert.equal(shared.version, version, 'an unchanged setting must not recompile');
  panes.setEnabled(false);
  assert.deepEqual(look(), before);
});
