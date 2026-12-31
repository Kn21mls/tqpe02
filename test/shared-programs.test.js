import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, Group, Mesh, MeshStandardMaterial, ShaderLib, Texture} from 'three';

// The same compile flag as the build the school of today runs in.
globalThis.NIS_RC07 = true;
const {finishSurfaces} = await import('../interior.js');
delete globalThis.NIS_RC07;

const names = ['floor_f2 · V104 • Линолеум', 'floor_f2 · 106 • Линолеум холл', 'room_108 · 102 • Светлый линолеум', 'floor_f2', 'floor_f1',
  'granite', 'stair', 'room_lab', 'room_it', 'room_class', 'ceiling', 'ceiling_diag', 'wall_int', 'wall_class', 'desk_laminate'];

test('materials share a program exactly when their shaders read the same', () => {
  for (const pictured of [false, true]) {
    const school = new Group(), materials = new Map(names.map(name => [name, new MeshStandardMaterial({name})]));
    for (const material of materials.values()) school.add(new Mesh(new BoxGeometry(), material));
    const picture = {map:new Texture(), tile:2.4}, albedo = pictured ? {floor_f1:picture, room_class:picture} : {};
    finishSurfaces(school, {capabilities:{getMaxAnisotropy:() => 4}}, {albedo, light1:new Texture(), light2:new Texture(), light3:new Texture()});
    const texts = new Map(), keys = new Map();
    for (const [name, material] of materials) {
      const shader = {...ShaderLib.physical, uniforms:{}};
      material.onBeforeCompile(shader, {});
      const text = shader.vertexShader + shader.fragmentShader, key = material.customProgramCacheKey();
      assert.equal(texts.get(key) ?? text, text, name + ' would be drawn with the shader of another material');
      assert.equal(keys.get(text) ?? key, key, name + ' makes the driver build a shader that is there already');
      texts.set(key, text);
      keys.set(text, key);
    }
    const key = name => materials.get(name).customProgramCacheKey();
    assert.equal(key(names[0]), key(names[1]));
    assert.notEqual(key('ceiling'), key('ceiling_diag'));
    assert.notEqual(key('room_lab'), key('room_it'), 'the evening of the physics room');
    assert.notEqual(key('floor_f1'), key('floor_f2'), 'joints between tiles, or a picture');
  }
});
