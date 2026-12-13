import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {test, expect} from '@playwright/test';

// Render the real atlas and runtime shader, with one isolated surface to
// measure specular response without diffuse/fixture exposure masking it.
test('a corridor outage removes its lamp from floor and glass reflections only', async ({page}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'fixed-pixel WebGL material regression');
  const errors = [];
  page.on('console', line => { if (line.type() === 'error') errors.push(line.text()); });
  page.on('pageerror', error => errors.push(error.message));
  const bundle = await build({
    stdin: {contents: `
      export * as T from 'three';
      export {reflectCeilingPanels} from './night-output.js';
      export {corridorFade, corridorShade} from './corridor-lights.js';
    `, resolveDir: process.cwd()},
    format: 'iife', globalName: 'nisReflectionProbe', bundle: true, write: false,
  });
  const atlasData = (await readFile('dist/night-panels.png')).toString('base64');
  await page.goto('about:blank');
  await page.addScriptTag({content: bundle.outputFiles[0].text});
  const result = await page.evaluate(async atlasData => {
    const {T, reflectCeilingPanels, corridorFade, corridorShade} = window.nisReflectionProbe;
    const atlas = await new T.TextureLoader().loadAsync('data:image/png;base64,' + atlasData);
    atlas.flipY = false;
    atlas.minFilter = T.LinearFilter;
    atlas.generateMipmaps = false;
    atlas.needsUpdate = true;
    const pool = atlas.clone();
    pool.minFilter = T.LinearMipmapLinearFilter;
    pool.generateMipmaps = true;
    pool.needsUpdate = true;
    const renderer = new T.WebGLRenderer();
    renderer.setSize(65, 65);
    const frame = new T.WebGLRenderTarget(65, 65);
    const camera = new T.PerspectiveCamera(38, 1, .01, 40);
    const aim = new T.Vector3();
    const pixel = new Uint8Array(4);
    const total = () => pixel[0] + pixel[1] + pixel[2];
    const probe = (glass) => {
      const scene = new T.Scene();
      const material = new T.MeshStandardMaterial({roughness: .3, color: 0xffffff});
      if (!glass) {
        // Same composition as the floor bake: it already shares corridorFade.
        material.onBeforeCompile = shader => corridorShade(shader, 'panelWorld');
      }
      reflectCeilingPanels(material, atlas, glass, {pool, strength: 1.2, peak: .17, cone: .18});
      const surface = new T.Mesh(new T.PlaneGeometry(5, 5), material);
      scene.add(surface);
      if (!glass) surface.rotation.x = -Math.PI / 2;
      function sample(lamp, side) {
        const [x, z] = lamp;
        const cx = x + side;
        if (glass) {
          // The line from eye to the virtual lamp intersects the glass at z-1.2.
          const pane = z - 1.2;
          camera.position.set(cx, 1.4, pane + 1);
          aim.set((cx * 1.2 + x) / 2.2, (1.4 * 1.2 + 3) / 2.2, pane);
        } else {
          camera.position.set(cx, 1.55, z + .65);
          aim.set((cx * 3 + x * 1.55) / 4.55, 0, (camera.position.z * 3 + z * 1.55) / 4.55);
        }
        surface.position.copy(aim);
        camera.lookAt(aim);
        renderer.setRenderTarget(frame);
        renderer.render(scene, camera);
        renderer.readRenderTargetPixels(frame, 32, 32, 1, 1, pixel);
        return total();
      }
      const target = [78.56, 44.61], neighbour = [78.56, 41.21];
      const take = () => [sample(target, -.8), sample(target, .65), sample(neighbour, -.8)];
      const on = take();
      corridorFade.value[0].set(target[0], 6.65, target[1], 1);
      const otherFloor = take();
      corridorFade.value[0].set(target[0], 2.95, target[1], .5);
      const fading = take();
      corridorFade.value[0].w = 1;
      const off = take();
      corridorFade.value[0].w = 0;
      const restored = take();
      return {on, otherFloor, fading, off, restored};
    };
    return {floor: probe(false), glass: probe(true)};
  }, atlasData);
  for (const surface of [result.floor, result.glass]) {
    expect(Math.min(...surface.on)).toBeGreaterThan(10);
    expect(surface.otherFloor).toEqual(surface.on);
    expect(surface.restored).toEqual(surface.on);
    for (let angle = 0; angle < 2; angle++) {
      expect(surface.off[angle]).toBeLessThan(surface.on[angle] * .4);
      expect(surface.fading[angle]).toBeLessThan(surface.on[angle]);
      expect(surface.fading[angle]).toBeGreaterThan(surface.off[angle]);
    }
    expect(surface.off[2]).toBe(surface.on[2]);
  }
  await testInfo.attach('reflection-samples', {body: JSON.stringify(result), contentType: 'application/json'});
  expect(errors).toEqual([]);
});
