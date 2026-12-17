// Run with node godot/tests/foyer_motion.mjs. Real browser/production bundler,
// deterministic stand-in for Godot's callbacks; does not load the WebGL game.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

const path = name => new URL(name,import.meta.url);
const {outputFiles} = await build({
  entryPoints:[path('../tools/foyer/entrance.js').pathname],bundle:true,minify:true,
  format:'iife',target:'es2021',write:false,define:{NIS_GODOT_CONFIG:'{}'},
});
const fixture = `globalThis.Engine = class {
  static getMissingFeatures(){ return []; }
  startGame({onProgress}){
    globalThis.fixtureProgress=onProgress;
    return new Promise((resolve,reject)=>{globalThis.fixtureFailure=reject;});
  }
};`;
const still = await readFile(path('../../dist/night-corridor-800.webp'));
const html = (await readFile(path('../tools/foyer/index.html'),'utf8'))
  .replace('<!--LOBBY_STILL-->',still.toString('base64'))
  .replace('<script src="index.js"></script>',`<script>${fixture}</script>`)
  .replace('/*NIS_FOYER*/',()=>outputFiles[0].text);
const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH});
const errors = [];
async function open(reducedMotion='no-preference') {
  const page = await browser.newPage({reducedMotion});
  page.on('pageerror',error=>errors.push(error));
  await page.route('https://foyer.test/',route=>route.fulfill({body:html,contentType:'text/html'}));
  await page.goto('https://foyer.test/');
  return page;
}
const ready = async page => page.evaluate(async ()=>{
  document.querySelector('#canvas').dataset.nisPage = 'home';
  await Promise.resolve();
  const canvas = document.querySelector('#canvas');
  const status = document.querySelector('#status');
  return {focus:document.activeElement===canvas,inert:canvas.inert,
    blocking:status ? getComputedStyle(status).pointerEvents!=='none' : false};
});
try {
  const page = await open();
  await page.evaluate(()=>{fixtureProgress(20,100);fixtureProgress(48,100);fixtureProgress(79,100);});
  await page.waitForFunction(()=>Math.abs(new DOMMatrix(getComputedStyle(document.querySelector('#bar')).transform).a-0.79)<0.011);
  assert.equal(await page.locator('#progress').getAttribute('aria-valuenow'),'79');
  assert.equal(await page.locator('#percent').textContent(),'79%');
  assert.deepEqual(await ready(page),{focus:true,inert:false,blocking:false});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.locator('#status').waitFor({state:'detached'});
  await page.close();
  console.log('PASS retargeted progress, immediate focus, interruption');
  const reduced = await open('reduce');
  await reduced.evaluate(()=>fixtureProgress(33,100));
  const scale = await reduced.locator('#bar').evaluate(node=>new DOMMatrix(getComputedStyle(node).transform).a);
  assert.ok(Math.abs(scale-0.33)<0.001);
  assert.deepEqual(await ready(reduced),{focus:true,inert:false,blocking:false});
  assert.equal(await reduced.locator('#status').count(),0);
  await reduced.close();
  console.log('PASS OS reduced motion and focus in one frame');
  const failure = await open();
  await failure.evaluate(()=>fixtureFailure());
  assert.equal(await failure.locator('#retry').isVisible(),true);
  assert.deepEqual(await ready(failure),{focus:true,inert:false,blocking:false});
  await failure.locator('#status').waitFor({state:'detached'});
  await failure.close();
  console.log('PASS failure affordance and late-ready recovery');
  const background = await open();
  await ready(background);
  await background.evaluate(()=>{
    Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  assert.equal(await background.locator('#status').count(),0);
  await background.close();
  console.log('PASS in-flight visual handoff cleans up when backgrounded');
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
