import {readFileSync} from 'node:fs';
import {Frustum, Matrix4, PerspectiveCamera, Vector3} from 'three';
import {computeBoundsTree} from 'three-mesh-bvh';
import {loadMapScene} from './check_map_geometry.js';
import {installDoors} from '../doors.js';
import {createPerfRoute} from '../perf-route.js';
import {createMapRenderRanges} from '../map-render-ranges.js';
import {createMapInstanceCulling} from '../map-instance-culling.js';

const map = JSON.parse(readFileSync(new URL('../dist/school-map.json',import.meta.url)));
const scene = await loadMapScene(readFileSync(new URL('../dist/' + map.geometry.url,import.meta.url)));
const doors = installDoors(scene,{extended:true});
scene.updateMatrixWorld(true);
const sources = [];
scene.traverse(mesh => {
  mesh.matrixAutoUpdate=false;
  if (!mesh.isMesh) return;
  sources.push(mesh);
  mesh.geometry.boundsTree ??= computeBoundsTree.call(mesh.geometry);
});
const prepare = performance.now();
const cull = createMapInstanceCulling(sources,doors);
const setupMs = performance.now()-prepare;
const ranges = createMapRenderRanges(sources,doors,{instanceCulling:false});
const camera = new PerspectiveCamera(72, Number(process.argv[2]) || 1408/605,.1,350);
const frustum = new Frustum(), local = new Frustum(), clip = new Matrix4(), transform = new Matrix4(), m = new Matrix4(), v = new Vector3();
const route = createPerfRoute(map.spawns), sourceSet = new Set(sources);
const median = values => [...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
const rows=[];
let checked = 0;

function tally() {
  let draws=0, triangles=0;
  scene.traverseVisible(mesh => {
    if (!mesh.isMesh || mesh.material.visible === false || mesh.frustumCulled && !frustum.intersectsObject(mesh)) return;
    const vertices = Math.min(mesh.geometry.drawRange.count, mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count);
    if (!vertices || mesh.count === 0) return;
    draws++; triangles += vertices/3*(mesh.count??1);
  });
  return [draws, triangles];
}
function matrixKey(mesh,n) {
  mesh.getMatrixAt(n,m);
  return m.elements.join(',');
}
function verifyOutside(mesh, matrix) {
  const {index,attributes} = mesh.geometry;
  local.setFromProjectionMatrix(transform.multiplyMatrices(clip,matrix));
  for(let i=0;i<index.count;i+=3) {
    if (!local.planes.some(plane => [i,i+1,i+2].every(j =>
      plane.distanceToPoint(v.fromBufferAttribute(attributes.position,index.getX(j))) < -.000001))) {
      throw Error('Potentially visible triangle rejected for '+mesh.material.name);
    }
    checked++;
  }
}
for(let i=0;i<144;i++) {
  const p = route(i/24*4000);
  camera.position.fromArray(p.position);camera.rotation.set(p.pitch,p.yaw,0,'YXZ');camera.updateMatrixWorld(true);
  frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  ranges.begin(camera);
  const baseline=tally();
  ranges.end();
  const visibleBefore=i%6===0 ? sources.filter(mesh=>mesh.visible) : [];
  const t=performance.now();
  cull.begin(camera);
  const cpuMs=performance.now()-t;
  const hidden = visibleBefore.filter(mesh=>!mesh.visible);
  ranges.begin(camera);
  const candidate=tally();
  if (candidate[0]>baseline[0] || candidate[1]>baseline[1]) throw Error('culling increased render load');
  const proxies = [];
  scene.traverseVisible(mesh => {if (mesh.isInstancedMesh && !sourceSet.has(mesh)) proxies.push(mesh);});
  for (const mesh of hidden) {
    if (!mesh.isInstancedMesh) verifyOutside(mesh,mesh.matrixWorld);
    else {
      const proxy = proxies.find(other=>other.parent===mesh.parent && other.geometry===mesh.geometry && other.matrixWorld.equals(mesh.matrixWorld));
      const visible = new Set(proxy ? Array.from({length:proxy.count},(_,i)=>matrixKey(proxy,i)) : []);
      for (let instance=0;instance<mesh.count;instance++) {
        if (visible.has(matrixKey(mesh,instance))) continue;
        mesh.getMatrixAt(instance,m);
        verifyOutside(mesh,m.premultiply(mesh.matrixWorld));
      }
    }
  }
  ranges.end();
  cull.end();
  rows.push({id:p.id, baseline,candidate,cpuMs});
}
for (const id of new Set(rows.map(row=>row.id))) {
  const selected=rows.filter(row=>row.id===id);
  const average=(key,j)=>Math.round(selected.reduce((sum,row)=>sum+row[key][j],0)/selected.length);
  console.log(JSON.stringify({id, draws:[average('baseline',0),average('candidate',0)],
    triangles:[average('baseline',1),average('candidate',1)],cpuMs:median(selected.map(row=>row.cpuMs))}));
}
console.log(JSON.stringify({setupMs, views:rows.length, exactTriangleChecks:checked, medianCpuMs:median(rows.map(row=>row.cpuMs))}));
