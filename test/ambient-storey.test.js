import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, Group, Mesh, MeshStandardMaterial, ShaderLib, Texture} from 'three';
import {finishSurfaces} from '../interior.js';
import {createSurfaceFinish} from '../surface-finish.js';

test('desktop bounce samples one covered storey for the centre and all four neighbours', () => {
  const material = new MeshStandardMaterial({name:'desk_laminate_305_top'});
  const room = new Group();
  room.add(new Mesh(new BoxGeometry(), material));
  const bake = {albedo:{}, light1:new Texture(), light2:new Texture(), light3:new Texture()};
  finishSurfaces(room, {}, bake);
  const finish = createSurfaceFinish(room);
  for (const enabled of [false, true]) {
    finish.setEnabled(enabled);
    const shader = {...ShaderLib.standard, uniforms:{}};
    material.onBeforeCompile(shader);
    const glsl = shader.fragmentShader;
    for (const floor of [1, 2, 3]) {
      assert.equal(shader.uniforms['ambientLight' + floor].value, bake['light' + floor]);
    }
    // An uncovered upper storey must keep the tall-room fallback, while
    // a covered one must not blend in fixtures from the level below.
    assert.match(glsl, /upperReceiver = upper\.a > \.25;\s+if \(upperReceiver\) area = upper;/);
    assert.match(glsl, /upperReceiver \? softFloorEnergy\(ambientLight3, uv, stride\)\s+: bakeWorld\.y < 3\.3 \? softFloorEnergy\(ambientLight1, uv, stride\)\s+: softFloorEnergy\(ambientLight2, uv, stride\)/);
    assert.equal(glsl.match(/texture2D\(receiver, uv [+-] vec2\(/g)?.length, 4);
  }
});
