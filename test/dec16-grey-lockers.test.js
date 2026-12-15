import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3} from 'three';
import {acceleratedRaycast, MeshBVH} from 'three-mesh-bvh';
import {splitParts} from '../doors.js';
import {createCoverCatalogue, clearCoverEntry, clearCoverPassage, prepareCoverSpots, releaseCoverSpots,
  reviewedGreyLockerPeekPitch, setCoverDoor, usesReviewedGreyLocker} from '../cover.js';
import {perforatedLockerFace, reviewedLockerFace} from '../grey-locker-visual.js';
import {createArenaRaycast} from '../hunt-arena.js';
import {loadMapScene} from '../tools/check_map_geometry.js';

test('opt-in RC07 grey lockers retain the existing physics but render the original leaf, punched round clusters and sealed side margins', async () => {
  const bytes = Buffer.concat([0,1].map(i=>readFileSync(new URL('../preview-assets/room-305/school.glb.part'+i,import.meta.url))));
  const scene = await loadMapScene(bytes);
  scene.updateMatrixWorld(true);
  const meshes = [], types = new Map();
  scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    if (!mesh.isInstancedMesh && mesh.geometry.index) {
      mesh.geometry.boundsTree = new MeshBVH(mesh.geometry,{indirect:true});
      mesh.raycast = acceleratedRaycast;
    }
    meshes.push(mesh);
    if (/^locker_door(?:_[12])?$/.test(mesh.material.name) && !types.has(mesh.material.name)) {
      const part = splitParts(mesh).find(p=>p.triangles.length===6);
      const good = reviewedLockerFace(part,{size:{z:0}});
      if (good) types.set(mesh.material.name,{part,good});
    }
  });
  assert.deepEqual([...types.keys()].sort(),['locker_door','locker_door_1','locker_door_2']);
  const ray = new Raycaster();
  function cast(targets, start, towards, far) {
    ray.set(start,towards);
    ray.far=far;
    return ray.intersectObjects(targets,false)[0];
  }
  for (const [name,{part,good}] of types) {
    assert.deepEqual(good.pattern.map(row=>row.length),[24,24],name);
    const geometry = perforatedLockerFace(part,good);
    const cut = new Mesh(geometry,new MeshBasicMaterial({side:DoubleSide}));
    cut.matrixWorld.copy(part.mesh.matrixWorld);
    const at = id=>new Vector3().fromBufferAttribute(part.mesh.geometry.attributes.position,id).applyMatrix4(part.mesh.matrixWorld);
    const finish = [at(good.corners[0]),at(good.corners[1]),at(good.corners[2]),at(good.corners[3])];
    const rect = (u,v)=>finish[0].clone().lerp(finish[1],u).lerp(finish[2].clone().lerp(finish[3],u),v);
    const side = finish[1].clone().sub(finish[0]).normalize();
    const normal = side.clone().cross(finish[2].clone().sub(finish[0])).normalize();
    const rayAt = point => cast([cut],point.clone().addScaledVector(normal,.02),normal.clone().negate(),.05);
    for (const [x,y] of good.pattern.flat()) {
      const centre = rect(x/256,1-y/1220);
      assert.equal(rayAt(centre),undefined,name+' centre');
      assert.equal(rayAt(centre.clone().addScaledVector(side,.002)),undefined,name+' near round edge');
      assert.ok(rayAt(centre.clone().addScaledVector(side,.006)),name+' outside round edge');
    }
    assert.ok(rayAt(rect(.5,.5)),name+' solid mid-panel');
    geometry.dispose();
    cut.material.dispose();
  }

  const hit = createArenaRaycast(meshes), opts={meshes,scene,hit,requireShell:true};
  const vanilla=createCoverCatalogue(opts);
  const reviewed=createCoverCatalogue({...opts,reviewedGreyLockers:true});
  const allGrey=reviewed.all().filter(spot=>spot.type==='locker');
  assert.ok(allGrey.length>=300,'stock compatible locker catalogue');
  assert.equal(allGrey.filter(usesReviewedGreyLocker).length,allGrey.length,
    'same material variants with a third planar UV column must receive the same treatment');
  const ref=new Vector3(66.7,4.79,27.8);
  const local=reviewed.near(ref,9).filter(s=>usesReviewedGreyLocker(s) && s.threshold.y>3.9&&s.threshold.y<5.72)
    .sort((a,b)=>a.threshold.distanceToSquared(ref)-b.threshold.distanceToSquared(ref));
  assert.ok(local.length>=10,'packed virtual locker bank');
  for (const spot of [local[0],local[3],local[8],local.at(-1)]) {
    const control=vanilla.get(spot.id);
    assert.equal(usesReviewedGreyLocker(control),false);
    assert.equal(reviewedGreyLockerPeekPitch(control),null);
    assert.deepEqual(spot,control,'opt-in must keep id, positions and dimensions');
    assert.ok(reviewedGreyLockerPeekPitch(spot)>.7 && reviewedGreyLockerPeekPitch(spot)<.94);
    const original = new Map(meshes.map(m=>[m,m.geometry]));
    const doors = new Map();
    assert.equal(Boolean(clearCoverEntry(spot,spot.entry,hit)),Boolean(clearCoverEntry(control,control.entry,hit)));
    prepareCoverSpots([control],doors);
    const controlGeometry=[...doors.keys()][0].geometry.index.array.slice();
    releaseCoverSpots([control],doors);
    prepareCoverSpots([spot],doors);
    const [physical] = doors.keys();
    assert.deepEqual(physical.geometry.index.array,controlGeometry,'real collision/detection leaf stays legacy');
    assert.equal(physical.visible,false,'only original geometry/UV with punched holes is drawn');
    const visual = scene.getObjectByName('Reviewed grey locker · perforated leaf');
    const stops = scene.getObjectByName('Reviewed grey locker · interior seam stops');
    assert.ok(visual&&stops);
    assert.equal(visual.material,physical.material);
    assert.ok(!meshes.includes(visual)&&!meshes.includes(stops),'presentation geometry stays out of the collision list');
    const panelMeshes = [visual,stops,...meshes.filter(m=>!m.isInstancedMesh && m.visible && (() => {
      m.geometry.computeBoundingBox();
      return m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld).distanceToPoint(spot.threshold)<2.2;
    })())];
    visual.geometry.computeBoundingBox();
    const world = visual.geometry.boundingBox.clone().applyMatrix4(visual.matrixWorld);
    const outward=spot.outward, tangent=new Vector3(-outward.z,0,outward.x);
    const centre=spot.threshold.clone().addScaledVector(outward,-.08);
    for (const y of [.26,.40,.55,.75,.88]) for(const x of [-.59,-.55,-.51,.51,.55,.59]){
      const from=spot.inside.clone().setY(world.min.y+(world.max.y-world.min.y)*y);
      const q=centre.clone().setY(from.y).addScaledVector(tangent,x*spot.dimensions.width);
      const dir=q.sub(from), length=dir.length();
      assert.ok(cast(panelMeshes,from,dir.normalize(),length+.11),`side gap at ${x},${y} on ${spot.id}`);
    }
    for (const level of [-.02,1.02]) for(const x of [-.35,0,.35]){
      const from=spot.inside.clone();
      const q=centre.clone().setY(world.min.y+(world.max.y-world.min.y)*level)
        .addScaledVector(tangent,x*spot.dimensions.width);
      const dir=q.sub(from), length=dir.length();
      assert.ok(cast(panelMeshes,from,dir.normalize(),length+.11),`top/bottom gap at ${x},${level}`);
    }
    // The static arena hash predates the animated cover leaf; follow the
    // game's mutable mesh list for passage checks instead.
    const dynamicHit = (p,d,far) => cast([physical,...panelMeshes.slice(2)],p,d,far);
    setCoverDoor(spot,1);
    assert.ok(visual.parent===physical.parent);
    assert.ok(clearCoverPassage(spot,dynamicHit));
    setCoverDoor(spot,0);
    assert.equal(clearCoverPassage(spot,dynamicHit),false);
    releaseCoverSpots([spot],doors);
    assert.equal(doors.size,0);
    assert.equal(scene.getObjectByName('Reviewed grey locker · perforated leaf'),undefined);
    assert.equal(scene.getObjectByName('Reviewed grey locker · interior seam stops'),undefined);
    for(const [mesh,geometry] of original) assert.equal(mesh.geometry,geometry,'restore packed originals');
  }
});
