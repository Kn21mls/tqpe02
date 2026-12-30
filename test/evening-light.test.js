import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {BoxGeometry, Group, Mesh, MeshStandardMaterial, Scene, ShaderLib, Texture} from 'three';

// Node isolates each test file. Simulate the same compile flag as the Solo
// build, not the legacy/main-menu build exercised by the other lighting tests.
globalThis.NIS_RC07 = true;
const {fieldDigest, loadSchoolField} = await import('../school-field.js');
const {finishSurfaces, lightInterior} = await import('../interior.js');
delete globalThis.NIS_RC07;

function prepare(...materials) {
  const model = new Group(), geometry = new BoxGeometry();
  for (const m of materials) model.add(new Mesh(geometry, m));
  const bake = {albedo:{}, panelPool:new Texture(), panelAtlas:new Texture()};
  finishSurfaces(model, {capabilities:{getMaxAnisotropy:() => 4}}, bake);
  return bake;
}

function compile(material) {
  const shader = {...ShaderLib.standard, uniforms:{}};
  material.onBeforeCompile(shader);
  return shader;
}

test('RC07 ceiling pool has one fixed footprint and uses the upper receiver, including without a volume', () => {
  const ceiling = new MeshStandardMaterial({name:'ceiling.001'});
  prepare(ceiling);
  const {fragmentShader, uniforms} = compile(ceiling);
  assert.ok(uniforms.ambientPanels);
  assert.equal(uniforms.schoolIrradiance, undefined);
  assert.equal(fragmentShader.match(/textureLod\(ambientPanels/g)?.length, 1);
  assert.match(fragmentShader, /upperReceiver \? vec2\(2\.,1\.\)/);
  assert.doesNotMatch(fragmentShader, /eveningBalance/);
});

test('RC07 real field feeds one bounded response before existing lighting cues and leaves textures intact', async () => {
  const field = await loadSchoolField(fieldDigest, async path =>
    new Response(await readFile(new URL('../dist/room-305/' + path, import.meta.url))));
  assert.ok(field?.isData3DTexture);
  const lino = new MeshStandardMaterial({name:'f3_lino_light', map:new Texture(), roughness:.35});
  const pane = new MeshStandardMaterial({name:'window_glass', transparent:true, roughness:.12});
  const bright = new MeshStandardMaterial({name:'led_panel'});
  const dimmer = new MeshStandardMaterial({name:'kz_led_panel_600_off'});
  const switched = new MeshStandardMaterial({name:'nis305_fixture_unlit', emissiveIntensity:0});
  const source = lino.map;
  const bake = prepare(lino, pane, bright, dimmer, switched);
  const floor = compile(lino), glass = compile(pane);
  assert.equal(lino.map, source);
  assert.equal(lino.roughness, .35);
  assert.equal(pane.roughness, .12);
  assert.equal(floor.uniforms.schoolIrradiance.value, field);
  assert.equal(floor.uniforms.panelPool.value, bake.panelPool);
  assert.equal(glass.uniforms.panelAtlas.value, bake.panelAtlas);
  assert.match(glass.fragmentShader, /panelLit\(hit/);
  assert.match(floor.fragmentShader, /panel \*= smoothstep\(.+localLight\)/);
  assert.equal(floor.fragmentShader.match(/texture\(schoolIrradiance/g)?.length, 1);
  assert.doesNotMatch(floor.fragmentShader,/eveningBalance|depthFade|keyLight - overlap/);
  assert.equal(floor.fragmentShader.match(/uniform vec4 corridorFade\[3\]/g)?.length, 1);
  assert.ok(dimmer.emissiveIntensity > 0 && dimmer.emissiveIntensity < bright.emissiveIntensity);
  assert.equal(switched.emissiveIntensity, 0);
});

test('transom transmission cannot change door or railing glass programs', () => {
  const [upper, rail, door] = ['glass', 'rail_glass', 'door_glass'].map(name =>
    new MeshStandardMaterial({name, transparent:true}));
  prepare(upper, rail, door);
  assert.match(compile(upper).vertexShader, /transom = smoothstep/);
  const {fragmentShader} = compile(upper);
  assert.match(fragmentShader, /diffuseColor.a = mix\(clearAlpha/);
  assert.equal(fragmentShader.match(/texture2D\(panelAtlas/g)?.length, 1);
  assert.match(fragmentShader, /mix\(fixture.r,fixture.g,.+topPane\)/);
  assert.match(fragmentShader, /outgoingLight = mix\(outgoingLight,.+roomReturn,topPane\)/);
  for (const pane of [rail, door]) {
    assert.notEqual(upper.customProgramCacheKey(), pane.customProgramCacheKey());
    assert.doesNotMatch(compile(pane).fragmentShader, /varying float transom|roomReturn|topPane/);
  }
});

test('Soft RC07 lighting lifts exposure without distance fog and preserves lamp contrast', () => {
  const scene = new Scene(), renderer = {};
  lightInterior(renderer,scene);
  assert.equal(scene.fog,null);
  assert.equal(renderer.toneMappingExposure,1.14);
  assert.deepEqual(scene.children.map(({isLight, name}) => isLight ? 'light' : name).sort(), ['evening sky', 'light']);
  const filament = new MeshStandardMaterial({name:'V77 · Тёплая нить 2900 K'});
  const led = new MeshStandardMaterial({name:'led_panel'});
  prepare(filament,led);
  assert.ok(filament.emissive.b < filament.emissive.g && filament.emissive.g < filament.emissive.r);
  assert.ok(filament.emissiveIntensity < led.emissiveIntensity);
});

test('the white gallery placeholder follows the existing tactile palette, not other floor finishes', () => {
  const sample = new MeshStandardMaterial({name:'tactile_yellow'});
  sample.color.setRGB(.760525, .450786, .021219);
  const raw = sample.color.clone();
  const strip = new MeshStandardMaterial({name:'tactile_yellow2', roughness:.63});
  const info = new MeshStandardMaterial({name:'tactile_ic'});
  prepare(sample, strip, info);
  assert.ok(strip.color.r > strip.color.g && strip.color.g > strip.color.b);
  assert.ok(strip.color.r < raw.r && strip.color.b > raw.b);
  assert.equal(strip.map, null);
  assert.equal(strip.roughness, .68);
  assert.ok(sample.color.equals(raw));
  assert.equal(info.color.getHex(), 0xffffff);
  const authored = new MeshStandardMaterial({name:'tactile_yellow2', color:0x7d6234});
  const authoredColor = authored.color.clone();
  prepare(sample, authored);
  assert.ok(authored.color.equals(authoredColor));
});

test('the classroom footprint is declared before reflective floor helpers call it', () => {
  const floor = new MeshStandardMaterial({name:'room_lab'});
  const glass = new MeshStandardMaterial({name:'window_glass', transparent:true});
  prepare(floor, glass);
  for (const material of [floor, glass]) {
    const {fragmentShader} = compile(material);
    assert.equal(fragmentShader.match(/float eveningPhysicsFootprint\(/g).length, 1);
    assert.ok(fragmentShader.indexOf('float eveningPhysicsFootprint(') < fragmentShader.indexOf('float panelLit('));
    assert.ok(fragmentShader.indexOf('float panelLit(') < fragmentShader.indexOf('eveningPhysicsFootprint(hit)'));
  }
});

test('fluorescent tubes do not cache the unmasked corridor lamp shader', () => {
  const tube = new MeshStandardMaterial({name:'fluor_tube'});
  const corridor = new MeshStandardMaterial({name:'kz_led_panel_600_off'});
  prepare(corridor, tube);
  assert.notEqual(tube.customProgramCacheKey(), corridor.customProgramCacheKey());
  assert.match(compile(tube).fragmentShader, /eveningPhysicsFootprint\(fixtureWorld.xz\)/);
  assert.doesNotMatch(compile(corridor).fragmentShader, /eveningPhysicsFootprint/);
});
