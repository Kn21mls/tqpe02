import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Vector3} from 'three';
import {loadMapCollision} from './check_map_geometry.js';
import {glossFixtures,glossLabViews} from '../floor-gloss-lab.js';

const {hit}=await loadMapCollision(await readFile(new URL('../dist/maps/school-d61c2ff1fe8ce791.glb',import.meta.url)),{extended:true});
const up=new Vector3(0,1,0),floorY=3.60009765625;
for (const [i,source] of glossFixtures.entries()) {
  const light=new Vector3(...source);
  const authored=hit(light.clone().addScaledVector(up,-.1),up,.25);
  assert.equal(authored?.object.material.name,'kz_led_panel_600_on','fixture '+i);
  assert.ok(authored.point.distanceTo(light)<.001);
  for (const [view,[cam]] of Object.entries(glossLabViews)) {
    if(view==='classroom')continue;
    const eye=new Vector3(...cam);
    const mirror=eye.clone().lerp(light,(eye.y-floorY)/(eye.y+light.y-2*floorY));
    mirror.y=floorY+.07;
    assert.equal(hit(mirror,up.clone().negate(),.09)?.object.material.name,'floor_f2',view+' floor '+i);
    for (const destination of [light,eye]) {
      const delta=destination.clone().sub(mirror), len=delta.length();
      assert.equal(hit(mirror,delta.normalize(),len-.075),undefined,view+' visible mirror ray '+i);
    }
  }
}
console.log('Four measured ceiling panels and eight true same-floor unobstructed center reflection paths.');
