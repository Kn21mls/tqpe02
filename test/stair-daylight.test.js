import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry, Group, Mesh, MeshStandardMaterial, ShaderLib, Texture} from 'three';
import {finishSurfaces} from '../interior.js';
import {landingPanel} from '../stair-daylight.js';
import {createSurfaceFinish, surfaceFinishProfile} from '../surface-finish.js';

function sceneFor(names) {
  const geometry = new BoxGeometry();
  const scene = new Group();
  const materials = names.map(name => new MeshStandardMaterial({name}));
  for (const material of materials) scene.add(new Mesh(geometry, material));
  return {scene, materials};
}

function prepare(scene) {
  finishSurfaces(scene, {capabilities: {getMaxAnisotropy: () => 4}}, {albedo:{}});
  return createSurfaceFinish(scene);
}

function compile(material) {
  const shader = {...ShaderLib.standard, uniforms:{}};
  material.onBeforeCompile(shader);
  assert.equal(shader.fragmentShader.match(/#include <aomap_fragment>/g)?.length,1);
  return shader;
}

const partition = 'V74 • Стенки лестницы по фото';

test('landing daylight composes with the bake and optional finishes, without extra draws or maps', () => {
  const {scene, materials:[wall,stair,rail]} = sceneFor(['wall_stair','stair','stainless',partition]);
  const geometry = scene.children.map(o=>o.geometry);
  const finish = prepare(scene);
  const cache = stair.customProgramCacheKey();
  const plain = compile(stair);
  assert.ok(plain.uniforms.stoneGrain.value.isDataTexture);
  assert.ok(plain.uniforms.floorLight1);
  assert.match(plain.fragmentShader,/basis\*\(surfaceWorld-/);
  assert.match(plain.fragmentShader,/float nosing/);
  assert.doesNotMatch(plain.fragmentShader,/float slat/);
  assert.match(compile(wall).fragmentShader,/basis\*\(bakeWorld-/);
  assert.match(compile(wall).fragmentShader,/float slat/);
  assert.match(compile(rail).fragmentShader,/float glint/);
  finish.setEnabled(true);
  const fine = compile(stair);
  assert.equal(fine.uniforms.stoneGrain.value,plain.uniforms.stoneGrain.value);
  assert.equal(fine.uniforms.nisFinishTile.value,compile(wall).uniforms.nisFinishTile.value);
  assert.equal(fine.fragmentShader.match(/textureGrad\(nisFinishTile/g)?.length,2);
  assert.match(fine.fragmentShader,/float nosing/);
  assert.notEqual(stair.customProgramCacheKey(),cache);
  finish.setEnabled(false);
  assert.equal(stair.customProgramCacheKey(),cache);
  assert.equal(compile(stair).fragmentShader,plain.fragmentShader);
  assert.deepEqual(scene.children.map(o=>o.geometry),geometry);
});

test('RC07 textures are not replaced; unrelated walls and transparent materials get no light patch', () => {
  const {scene,materials:[stair,wall,pane]} = sceneFor(['stair','wall_class','wall_stair',partition]);
  const original = stair.map = new Texture();
  pane.transparent = true;
  prepare(scene);
  assert.equal(stair.map,original);
  assert.equal(compile(stair).uniforms.stoneGrain,undefined);
  assert.match(compile(stair).fragmentShader,/float nosing/);
  for (const material of [wall,pane]) assert.doesNotMatch(compile(material).fragmentShader,/mat3 basis/);
  const other = sceneFor(['wall_stair']);
  prepare(other.scene);
  assert.doesNotMatch(compile(other.materials[0]).fragmentShader,/float slat/);
  assert.deepEqual(['wall_305_plaster','room_305_floor','V74 • Дерево дверной коробки',
    'V74 • Нержавеющие окантовки','screen_305_lcd'].map(surfaceFinishProfile),
    ['lime','glaze','oak','brushed',null]);
});

test('flight 17: only the facing blind receives the non-emissive evening finish', () => {
  const {scene,materials:[wall,tread,rail,other]} =
    sceneFor(['wall_stair','stair','stainless','wall_int',partition]);
  prepare(scene);
  const [blind,stone,steel,plain] = [wall,tread,rail,other].map(m => compile(m).fragmentShader);
  assert.match(blind,/abs\(p.z-4.745\) < .024 && n.z < -.8/);
  assert.doesNotMatch(blind,/totalEmissiveRadiance\s*\+=/);
  assert.match(blind,/finish, surround/);
  for (const shader of [blind,stone,steel]) {
    assert.ok(shader.includes('vec3 toLight = vec3(' + landingPanel.join(', ') + ') - p;'));
    const patch = shader.slice(shader.indexOf('const mat3 basis'),shader.indexOf('#include <aomap_fragment>'));
    assert.match(patch,/abs\(p.x\)<1.31/);
    assert.doesNotMatch(patch,/texture|sampler|uniform|discard/);
  }
  assert.match(stone,/toLight.xz .*r.y \/ toLight.y/);
  for (const shader of [stone,steel,plain]) assert.doesNotMatch(shader,/vec3 slats/);
  assert.doesNotMatch(plain,/vec3 panelLight/);
});
