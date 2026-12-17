// Build-time only. Mirror tour.js's reviewed single-player RC07 layer without
// touching the authoritative network collision source or the GLB itself.
import assert from 'node:assert/strict';
import {Float32BufferAttribute, Mesh, Raycaster, Vector3} from 'three';
import {acceleratedRaycast, computeBoundsTree} from 'three-mesh-bvh';
import {findCoverSpots, prepareCoverSpots, reviewedGreyLockerPeekPitch, usesReviewedGreyLocker} from '../../cover.js';
import {scanSchoolProps} from '../../school-props.js';
import {loadMapScene} from '../../tools/check_map_geometry.js';
import {repairRC07Fixtures} from '../../rc07-fixtures.js';
import {restoreOralHall, applyGroundFloorReview} from '../../oral-hall.js';
import {repairStairEntry} from '../../stair-entry.js';
import {clearF2CorridorBlocker} from '../../structural-corridor-f2.js';
import {restoreLoungeF2} from '../../structural-lounge-f2.js';
import {closeInfoCenterFascia} from '../../structural-infocenter-fascia.js';
import {removeMarkedLoungeLockerBank} from '../../lounge-end-locker-bank.js';
import {installDoors} from '../../doors.js';
import {fitLibraryEntrance, registerLibraryDoors} from '../../structural-library.js';
import {recessLk3Entrance} from '../../lk3-recess.js';
import {closeNetworkRoomDoors} from '../../rc07-network-map.js';

export async function loadSoloCollision(bytes, digest) {
  const scene = await loadMapScene(bytes);
  repairRC07Fixtures(scene);
  restoreOralHall(scene);
  // Fail the bake instead of quietly shipping the older map if any predicate drifts.
  assert.ok(repairStairEntry(scene, digest), 'Solo stairs');
  assert.ok(clearF2CorridorBlocker(scene), 'Solo F2 corridor');
  assert.ok(applyGroundFloorReview(scene), 'Solo F1 hall');
  assert.ok(restoreLoungeF2(scene), 'Solo F2 lounge');
  assert.ok(closeInfoCenterFascia(scene), 'Solo F2 fascia');
  assert.ok(removeMarkedLoungeLockerBank(scene), 'Solo locker bank');
  const doors = installDoors(scene, {extended:true, room305:true});
  const library = fitLibraryEntrance(scene);
  assert.equal(library?.leaves.length, 2, 'Solo library entrance');
  registerLibraryDoors(doors, library);
  assert.ok(recessLk3Entrance(scene, doors, {preserveStair:true}), 'Solo LK3');
  // The mesh is encoded in closed hinge space. Restore only the Solo cracks
  // at runtime using seedRoomDoors' defaultAngle, never as part of the mesh.
  closeNetworkRoomDoors(doors);
  scene.updateMatrixWorld(true);
  const sourceMeshes = [], meshes = [];
  scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    sourceMeshes.push(mesh);
    mesh.geometry.boundsTree ??= computeBoundsTree.call(mesh.geometry);
    if (mesh.isInstancedMesh) {
      for (let i=0; i<mesh.count; ++i) {
        const part = new Mesh(mesh.geometry, mesh.material);
        mesh.getMatrixAt(i, part.matrixWorld);
        part.matrixWorld.premultiply(mesh.matrixWorld);
        part.raycast = acceleratedRaycast;
        meshes.push(part);
      }
    } else {
      mesh.raycast = acceleratedRaycast;
      meshes.push(mesh);
    }
  });
  const ray = new Raycaster();
  ray.firstHitOnly = true;
  const hit = (origin, direction, distance) => {
    ray.set(origin, direction);
    ray.far = distance;
    return ray.intersectObjects(meshes, false)[0];
  };
  // Resolve the same visibility/interaction records as the accepted Solo
  // map; removed lockers must not leave phantom interaction points.
  const props=scanSchoolProps(sourceMeshes).entries;
  const spots=findCoverSpots({scene,meshes,hit,requireShell:true,reviewedGreyLockers:true,props});
  const covers=spots.map(spot=>({
    id:spot.id,...(spot.prop ? {prop:spot.prop}:{}), entry:spot.entry.toArray(),
    threshold:spot.threshold.toArray(), inside:spot.inside.toArray(), ...(usesReviewedGreyLocker(spot) ? {
      peekPitch:reviewedGreyLockerPeekPitch(spot)
    }:{})
  })).sort((a,b)=>a.id.localeCompare(b.id,'en'));
  const reviewed=spots.filter(usesReviewedGreyLocker), fits=new Map(
    [...reviewed].sort((a,b)=>a.id.localeCompare(b.id,'en')).map((spot,index)=>[spot.id,{spot,tag:index+1}]));
  const old=new Set(sourceMeshes);
  prepareCoverSpots(reviewed);
  scene.updateMatrixWorld(true);
  let faces=0;
  scene.traverse(mesh=>{
    if (!mesh.isMesh || old.has(mesh)) return;
    if (mesh.visible) {
      // Exterior perforated face plus inward-facing seam stops. Their
      // invisible original leaf supplies physical collision, not the vents.
      mesh.userData.visualOnly=true;
      if (mesh.name==='Reviewed grey locker · perforated leaf') {
        const fit=fits.get(mesh.parent.userData.coverId);
        assert.ok(fit && !fit.motion,'Missing or duplicate visual locker ID');
        const pivot=mesh.parent.getWorldPosition(new Vector3());
        const tangent=fit.spot.threshold.clone().sub(pivot).setY(0);
        tangent.addScaledVector(fit.spot.outward,-tangent.dot(fit.spot.outward));
        const angle=Math.sign(new Vector3().crossVectors(new Vector3(0,1,0),tangent).dot(fit.spot.outward)) * Math.PI*.49;
        assert.ok(Math.abs(angle)>1.5 && tangent.length()>.10,'Invalid RC07 locker hinge');
        fit.motion={tag:fit.tag,pivot:pivot.toArray(),angle};
        // Tag each existing vertex, without a per-locker node or draw call.
        // UV2 is unused by the RC07 shader and retained at full precision.
        const ids=new Float32Array(mesh.geometry.attributes.position.count*2);
        for (let i=0;i<ids.length;i+=2) ids[i]=fit.tag;
        mesh.geometry.setAttribute('uv1',new Float32BufferAttribute(ids,2));
        mesh.userData.lockerLeaf=true;
        ++faces;
      }
      meshes.push(mesh);
    } else {
      assert.ok(meshes.includes(mesh) && mesh.parent.userData.coverId);
      mesh.userData.collisionOnly=true;
    }
  });
  assert.equal(faces,reviewed.length,'Missing reviewed locker face');
  assert.ok(faces>300,'No RC07 locker perforations found');
  for (const cover of covers) {
    const fit=fits.get(cover.id);
    if (fit) cover.lockerMotion=fit.motion;
  }
  return {meshes, doors, hit, sourceMeshes, covers, props};
}
