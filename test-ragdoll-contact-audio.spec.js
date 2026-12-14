import {expect, test} from '@playwright/test';
import {build} from 'esbuild';

test('a real jointed Rapier landing plays one local Web Audio voice only after opt-in', async ({page}) => {
  const bundle = await build({stdin:{resolveDir:process.cwd(),contents:`
    export {BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Vector3} from 'three';
    export {createSchoolPhysics, preparePhysics} from './school-physics.js';
    export {playImpact, schoolAudioRunning, setSchoolAudio, setSchoolAudioMix, unlockSchoolAudio} from './school-audio.js';
  `},format:'iife',globalName:'fallGame',bundle:true,write:false});
  await page.goto('about:blank');
  await page.setContent('<button>Enable audio</button>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.evaluate(async () => {
    const {BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Vector3, createSchoolPhysics,
      preparePhysics, playImpact, setSchoolAudio, unlockSchoolAudio} = window.fallGame;
    const results = [];
    let frame;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      // The about:blank run uses the existing offline fallback thump, with no assets.
      if (Math.abs(this.buffer.duration - .11) < .0001) results.push(frame);
      return start.apply(this,args);
    };
    document.querySelector('button').onclick = () => {setSchoolAudio(true); unlockSchoolAudio();};
    await preparePhysics();
    window.dropFixture = carry => {
      const lengths = results.length;
      let contacts = 0;
      const floor = new Mesh(new BoxGeometry(10,.2,10),new MeshBasicMaterial());
      floor.position.y = -.1;
      const scene = new Scene(), camera = new PerspectiveCamera();
      camera.position.set(0,1.62,0);
      scene.add(floor); scene.updateMatrixWorld(true);
      frame = -25;
      const sandbox = createSchoolPhysics({scene,meshes:[floor],doors:new Map(),camera,hit:() => null,activities:false,
        clock:() => (frame + 25) * 1000 / 60,
        onRagdollContact(strength) {contacts++; playImpact(.38 * strength,0,[105,960]);},
      });
      const update = n => {for(let i=0;i<n;i++) {frame++; sandbox.update(1/60,1.62);}};
      try {
        update(25);
        let seed = 18;
        const random = Math.random;
        try {
          Math.random = () => ((seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 2**32);
          sandbox.startRagdoll({feet:new Vector3(),impulse:new Vector3(0,.84,1.82)});
        } finally {Math.random = random;}
        update(4);
        if (carry) {
          sandbox.moveRagdollAnchor([.8,.35,.1],true);
          update(8);
          sandbox.moveRagdollAnchor([.8,.85,.1],false);
        }
        update(180);
        return {contacts, soundFrames:results.slice(lengths)};
      } finally {
        sandbox.dispose(); floor.geometry.dispose(); floor.material.dispose();
      }
    };
  });
  expect(await page.evaluate(() => window.dropFixture(false))).toEqual({contacts:1,soundFrames:[]});
  await page.getByRole('button',{name:'Enable audio'}).click();
  await expect.poll(() => page.evaluate(() => window.fallGame.schoolAudioRunning())).toBe(true);
  const heard = await page.evaluate(() => window.dropFixture(false));
  expect(heard.contacts).toBe(1);
  expect(heard.soundFrames).toHaveLength(1);
  expect(heard.soundFrames[0]).toBeGreaterThan(4);
  expect(await page.evaluate(() => window.dropFixture(true))).toEqual({contacts:0,soundFrames:[]});
  expect(await page.evaluate(() => {
    window.fallGame.setSchoolAudioMix({effects:0});
    return window.dropFixture(false);
  })).toEqual({contacts:1,soundFrames:[]});
});
