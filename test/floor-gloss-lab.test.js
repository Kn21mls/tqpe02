import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry,Group,Mesh,MeshStandardMaterial,Vector4} from 'three';
import {createFloorGlossLab,glossFixtures,glossFixturePower,glossLabAvailable,
  glossLabRequested,patchFloorGloss} from '../floor-gloss-lab.js';

test('floor gloss is only explicit loopback Solo Free Play outside Potato', () => {
  assert.equal(glossLabRequested('127.0.0.1','?floorGlossLab=1'),true);
  assert.equal(glossLabRequested('localhost',''),false);
  assert.equal(glossLabRequested('nisfiles.vercel.app','?floorGlossLab=1'),false);
  assert.equal(glossLabAvailable(true,null,'low'),true);
  assert.equal(glossLabAvailable(true,null,'potato'),false);
  assert.equal(glossLabAvailable(true,{},'medium'),false);
  assert.equal(glossLabAvailable(false,null,'high'),false);
});

test('program hook changes exact floor only, and restores stock material identity', () => {
  const meshes=new Group(), geometry=new BoxGeometry();
  const mats=['floor_f2','floor_f1','rail_glass','stair'].map(name=>new MeshStandardMaterial({name}));
  for (const mat of mats) meshes.add(new Mesh(geometry,mat));
  const saved=mats.map(m=>[m.onBeforeCompile,m.customProgramCacheKey]);
  const lab=createFloorGlossLab(meshes);
  lab.setEnabled(true);
  assert.notEqual(mats[0].onBeforeCompile,saved[0][0]);
  assert.deepEqual(mats.slice(1).map(m=>[m.onBeforeCompile,m.customProgramCacheKey]),saved.slice(1));
  lab.setEnabled(false);
  assert.deepEqual(mats.map(m=>[m.onBeforeCompile,m.customProgramCacheKey]),saved);
});

test('local analytic branch bypasses original panel samples and preserves the unmatched shader', () => {
  assert.equal(patchFloorGloss('float panel = 0.;'),'float panel = 0.;');
  const patched=patchFloorGloss('float floorStretch; float panel = 0.; if (true) panel = ceilingPanel(); float grazing = 0.;');
  assert.match(patched,/if \(localGloss > \.999\) \{[^}]+glossFootprints\([^}]+\}\s*else\s*if \(true\) panel = ceilingPanel/);
  assert.doesNotMatch(patched,/texture\w*\(/);
});

test('the rare lamp cue suppresses only the same-height targeted fixture', () => {
  const [x,y,z]=glossFixtures[0];
  const points=[new Vector4(x,y,z,1), new Vector4(x,y+3,z,1)];
  assert.equal(glossFixturePower(glossFixtures[0],points),0);
  assert.equal(glossFixturePower(glossFixtures[0],points.slice(1)),1);
  assert.equal(glossFixturePower(glossFixtures[1],points),1);
});
