import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {build} from 'esbuild';
import {BoxGeometry, Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, ShaderLib, Texture} from 'three';
import {livingTapeProfile} from '../living-tape.js';

// Node isolates each test file. Simulate the same compile flag as the Solo
// build, not the legacy/main-menu build exercised by the other lighting tests.
globalThis.NIS_RC07 = true;
const {fieldDigest, loadSchoolField} = await import('../school-field.js');
const {finishSurfaces, lightInterior} = await import('../interior.js');
const {createNightOutput} = await import('../night-output.js');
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

test('RC07 ceiling pool has fixed footprints and uses the upper receiver, including without a volume', () => {
  const ceiling = new MeshStandardMaterial({name:'ceiling.001'});
  prepare(ceiling);
  const {fragmentShader, uniforms} = compile(ceiling);
  assert.ok(uniforms.ambientPanels);
  assert.equal(uniforms.schoolIrradiance, undefined);
  assert.equal(fragmentShader.match(/textureLod\(ambientPanels/g)?.length, 2);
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
  assert.match(floor.fragmentShader,/float pendant = smoothstep\(.+energy.y\)/);
  assert.match(floor.fragmentShader,/float fitting = smoothstep\(.+flux.b\)/);
  assert.equal(floor.fragmentShader.match(/uniform vec4 corridorFade\[3\]/g)?.length, 1);
  const merged = floor.fragmentShader.indexOf('bakedLight + keyLight - overlap');
  assert.ok(merged >= 0 && merged < floor.fragmentShader.indexOf('float corridorDarkening'));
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

test('after-hours lighting separates the warm filament from panels and reuses scene fog', () => {
  const scene = new Scene(), renderer = {};
  lightInterior(renderer,scene);
  assert.ok(scene.fog.isFogExp2);
  assert.equal(scene.fog.density,Math.sqrt(.00153));
  assert.equal(renderer.toneMappingExposure,1.04);
  assert.equal(scene.children.length,1);
  const filament = new MeshStandardMaterial({name:'V77 · Тёплая нить 2900 K'});
  const led = new MeshStandardMaterial({name:'led_panel'});
  prepare(filament,led);
  assert.ok(filament.emissive.b < filament.emissive.g && filament.emissive.g < filament.emissive.r);
  assert.ok(filament.emissiveIntensity < led.emissiveIntensity);
});

test('Look Around preset and reduced motion are read without writing to the menu', () => {
  const browser = {navigator:{deviceMemory:2},localStorage:{getItem:()=>null}};
  assert.equal(livingTapeProfile(browser).preset,'lite');
  browser.navigator = {deviceMemory:8,hardwareConcurrency:8};
  assert.equal(livingTapeProfile(browser).preset,'full');
  browser.localStorage.getItem = key => ({'nis-living-vhs-v2':'off','nis-living-reduced-v2':'true'})[key];
  assert.deepEqual(livingTapeProfile(browser),{preset:'off',reduced:true});
  browser.localStorage.getItem = () => {throw Error('blocked')};
  assert.deepEqual(livingTapeProfile(browser),{preset:'full',reduced:false});
});

test('RC07 keeps Potato direct, weak presets on Lite and Full within the old single-pass budget', () => {
  const draws = [], scene = {}, camera = new PerspectiveCamera();
  const output = createNightOutput({
    toneMappingExposure:1, extensions:{has:()=>true}, capabilities:{maxSamples:4},
    getDrawingBufferSize: size => size.set(640,360),
    setRenderTarget() {}, render: screen => draws.push(screen),
  });
  output.configure('potato',true);
  output.render(scene,camera);
  assert.deepEqual(draws,[scene]);
  output.configure('low',true);
  output.render(scene,camera);
  const post = draws.at(-1).children[0].material;
  assert.equal(post.defines.SOFT_BLOOM, undefined);
  assert.equal(post.defines.CONTACT, undefined);
  output.configure('medium',true);
  assert.equal(post.defines.SOFT_BLOOM,1);
  assert.equal(post.defines.CONTACT,1);
  assert.equal(post.fragmentShader.match(/tapeNeighbour\(uv/g)?.length,6);
  assert.doesNotMatch(post.fragmentShader,/halo \+=|grain \* .016/);
  assert.match(post.fragmentShader,/floor\(tick\*24\.\)/);
  assert.ok(post.fragmentShader.indexOf('colour = tapeOptical') > post.fragmentShader.indexOf('#include <colorspace_fragment>'));
  output.render(scene,camera,1,true);
  assert.equal(post.uniforms.tick.value,0);
  output.configure('medium',false);
  output.render(scene,camera);
  assert.equal(post.uniforms.effect.value,0);
  assert.equal(post.defines.SOFT_BLOOM,undefined);
  assert.equal(post.uniforms.tick.value,0);
  assert.equal(draws.length,7); // one direct draw, three scene/composite pairs
});

test('built balance control is localhost-only and unavailable to the main menu', async () => {
  for (const solo of [true,false]) {
    const {outputFiles} = await build({
      entryPoints:['school-field.js'], bundle:true, write:false, minify:true,
      format:'cjs', external:['three'], define:{NIS_RC07:String(solo)},
    });
    for (const hostname of ['localhost','127.0.0.1','nisfiles.vercel.app','localhost.example']) {
      const window = {location:{hostname,search:'?nisEveningBalance=1'}};
      runInNewContext(outputFiles[0].text, {module:{exports:{}}, require:createRequire(import.meta.url), window});
      const local = hostname === 'localhost' || hostname === '127.0.0.1';
      assert.equal(window.nisEveningBalance?.value, solo && local ? .5 : undefined);
    }
  }
});
