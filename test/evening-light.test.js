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
  assert.equal(scene.children.length,1);
  const filament = new MeshStandardMaterial({name:'V77 · Тёплая нить 2900 K'});
  const led = new MeshStandardMaterial({name:'led_panel'});
  prepare(filament,led);
  assert.ok(filament.emissive.b < filament.emissive.g && filament.emissive.g < filament.emissive.r);
  assert.ok(filament.emissiveIntensity < led.emissiveIntensity);
});

test('RC07: both floor reflection kernels keep adjacent lobes within one footprint, without extra taps', () => {
  const floor = new MeshStandardMaterial({name:'floor_f2'});
  prepare(floor);
  const {fragmentShader: fs} = compile(floor);
  assert.equal(fs.match(/textureLod\(panelPool,/g)?.length, 1);
  assert.match(fs, /int taps = rc07FastReflection \? 2 : 4/);
  const [, fast, high, stretch] = fs.match(
    /floorStretch = \(rc07FastReflection \? ([.\d]+) : ([.\d]+)\) \* \(1\. \+ ([.\d]+) \* rake \* rake\)/
  );
  // Worst case is a grazing view. Distances are in roughness-cone widths.
  const grazing = 1 + Number(stretch);
  assert.ok(2 * .58 * Number(fast) * grazing <= 1);
  assert.ok(2 / 3 * Number(high) * grazing <= 1);
  assert.match(fs, /glint \/ \(1\. \+ glint \*/);
  assert.match(fs, /panelLit\(footprint/);
});

test('RC07: material response does not alter actor lighting or add a second volume fetch', async () => {
  const {lightSchoolMaterial} = await import('../school-field.js');
  const field = await loadSchoolField(fieldDigest, async path =>
    new Response(await readFile(new URL('../dist/room-305/' + path, import.meta.url))));
  const actor = new MeshStandardMaterial(), wall = new MeshStandardMaterial({name:'wall_int'});
  lightSchoolMaterial(actor);
  prepare(wall);
  const body = compile(actor), plaster = compile(wall);
  for (const shader of [body, plaster]) {
    assert.equal(shader.uniforms.schoolIrradiance.value, field);
    assert.equal(shader.fragmentShader.match(/texture\(schoolIrradiance/g)?.length, 1);
  }
  assert.match(body.fragmentShader, /\.18 \+ \.02 \* nw\.y \+ key\*\.44/);
  assert.match(plaster.fragmentShader, /key \* \(\.50 - \.11 \* max\(0\., nw\.y\)\)/);
  assert.ok(plaster.uniforms.ambientLight1 && plaster.uniforms.ambientLight3);
});

test('RC07 pendant shades retain translucency with a warmer, local return on the canopy only', () => {
  const shade = new MeshStandardMaterial({name:'V77 · Стекло подвесок', transparent:true, opacity:.36});
  const bulb = new MeshStandardMaterial({name:'V77 · Тёплая нить 2900 K'});
  const canopy = new MeshStandardMaterial({name:'grid_bronze'});
  const plaster = new MeshStandardMaterial({name:'wall_int'});
  prepare(shade, bulb, canopy, plaster);
  assert.equal(shade.opacity, .36);
  assert.ok(shade.transparent && shade.emissive.r > shade.emissive.g && shade.emissive.g > shade.emissive.b);
  assert.ok(shade.emissiveIntensity > 1 && shade.emissiveIntensity < bulb.emissiveIntensity);
  assert.match(compile(canopy).fragmentShader, /ceilingLight \+= .*bounce \* bounce \* bounce/);
  assert.doesNotMatch(compile(plaster).fragmentShader, /toChandelier/);
});
