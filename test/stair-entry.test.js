import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {Raycaster, Vector3} from 'three';
import {loadMapScene} from '../tools/check_map_geometry.js';
import {repairStairEntry, shortFlight, shortRiser} from '../stair-entry.js';
import {landingPanel} from '../stair-daylight.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url));
const maps = {
  full: () => read('dist/maps/school-d61c2ff1fe8ce791.glb'),
  rc07: () => Buffer.concat([0,1].map(i => read('preview-assets/room-305/school.glb.part' + i))),
};
const q = Math.SQRT1_2;
const forward = new Vector3(-q, 0, q);
const point = (u,h,d,center = 74.285) => new Vector3(
  (center-11.16)/2-(u+d)*q, 3.61+h, (center+11.16)/2+(d-u)*q
);

for (const [key, readMap] of Object.entries(maps)) {
  test(key + ': one flush stair 17 entrance, closed side walls and solid landing', async () => {
    const bytes = readMap();
    const digest = createHash('sha256').update(bytes).digest('hex');
    const scene = await loadMapScene(bytes);
    assert.equal(repairStairEntry(scene, 'unknown'), false);
    assert.ok(repairStairEntry(scene, digest));
    assert.equal(repairStairEntry(scene, digest), false);
    scene.updateMatrixWorld(true);
    const meshes = [], stairs = [], panels = [];
    scene.traverse(m => {
      if (!m.isMesh || m.isInstancedMesh) return;
      if (m.material.name === 'stair') stairs.push(m);
      if (m.material.name === 'led_panel') panels.push(m);
      if (m.name.startsWith('StairEntry17-') && m.material.vertexColors) {
        assert.equal(m.geometry.attributes.color.count, m.geometry.attributes.position.count);
      }
      if (/^V74|^(skirting|wall_int|wall_stair|stair|stainless)$/.test(m.material.name)) meshes.push(m);
    });
    const cast = (p,dir,length,targets = meshes) => new Raycaster(p, dir, 0, length).intersectObjects(targets,false)[0];
    // The rendered spill must follow a real fixture, not the window. Probe
    // its centre and both diagonals in the actual packed gameplay assets.
    const [uLight,hLight,dLight] = landingPanel;
    for (const dx of [-.26,0,.26]) for (const dz of [-.26,0,.26]) {
      const probe = point(uLight+dx,hLight-.3,dLight+dz);
      const panel = cast(probe,new Vector3(0,1,0),.4,panels);
      assert.ok(panel && Math.abs(panel.distance-.3) < .01, 'flight 17 panel at '+[dx,dz]);
    }
    for (const u of [-.6,-.4,-.25,0,.25,.4,.6]) {
      for (const h of [.035,.1,1,1.72,2.1]) {
        assert.equal(cast(point(u,h,-2),forward,3.5), undefined, 'open path through jamb at '+[u,h]);
      }
      const floor = cast(point(u,.12,.9),new Vector3(0,-1,0),.2);
      assert.equal(floor.object.name,'StairEntry17-stair');
    }
    for (const sign of [-1,1]) {
      const wing = cast(point(sign*.95,1,-2), forward, 1);
      assert.equal(wing.object.name, 'StairEntry17-wall_int');
      assert.ok(Math.abs(wing.distance-.72)<.01);
      const side = cast(point(0,1,.4),new Vector3(-sign*q,0,-sign*q),1.3);
      assert.equal(side.object.name, 'StairEntry17-wall_stair');
      assert.ok(!shortRiser(wing) && !shortRiser(side));
    }
    assert.equal(cast(point(0,.7,1.3),forward,.6).object.material.name, 'stainless', 'central post remains solid');
    // Other staircase still has its original inner jamb at depth 0.
    assert.equal(cast(point(.95,1,-.5,34.675),forward,.7).object.material.name, 'V74 • Стенки лестницы по фото');

    // Probe both 12-riser runs in both stairwells, including the slanted
    // toe rays the capsule casts on diagonal approaches to the short treads.
    for (const center of [74.285,34.675]) {
      for (const sign of [-1,1]) {
        const toe = forward.clone().multiplyScalar(sign).applyAxisAngle(new Vector3(0,1,0), .12);
        for (let i=0; i<12; i++) {
          const d = sign === 1 ? 1.732+i*.1905 : 4.019-i*.1905;
          const h = (sign === 1 ? 0 : 2.021) + i*.16825;
          const start = point(sign*.62,h+.1,d-sign*.06,center);
          const riser = cast(start,toe,.12,stairs);
          assert.ok(shortFlight(start) && riser && shortRiser(riser), 'riser '+[center,sign,i]);
          const tread = cast(point(sign*.62,h+.24,d+sign*.07,center),new Vector3(0,-1,0),.12,stairs);
          assert.ok(tread && !shortRiser(tread), 'horizontal tread remains a floor');
        }
      }
    }
  });
}
