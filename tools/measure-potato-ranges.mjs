import {readFileSync} from 'node:fs';
import {Frustum, Matrix4, PerspectiveCamera, Vector3} from 'three';
import {computeBoundsTree} from 'three-mesh-bvh';
import {loadMapScene} from './check_map_geometry.js';
import {installDoors} from '../doors.js';
import {createPerfRoute} from '../perf-route.js';
import {createMapRenderRanges} from '../map-render-ranges.js';

const map=JSON.parse(readFileSync(new URL('../dist/school-map.json', import.meta.url)));
const scene=await loadMapScene(readFileSync(new URL('../dist/'+map.geometry.url, import.meta.url)));
const doors=installDoors(scene,{extended:true});scene.updateMatrixWorld(true);
const originals=[];scene.traverse(m=>{if(m.isMesh)originals.push(m);});
for(const mesh of originals)if(!mesh.geometry.boundsTree)computeBoundsTree.call(mesh.geometry);
const t=performance.now(),controller=createMapRenderRanges(originals,doors),prepare=performance.now()-t;
const meshes=[];scene.traverse(m=>{if(m.isMesh)meshes.push(m);});
const added=meshes.filter(m=>!originals.includes(m));
const camera=new PerspectiveCamera(72, Number(process.argv[2]) || 1408/605, .1, 350),matrix=new Matrix4(),route=createPerfRoute(map.spawns), fr=new Frustum(),local=new Matrix4(),localFr=new Frustum(),v=new Vector3();
const samples=[];
let exact=0;
function tally(){
 let calls=0,triangles=0;
 for(const m of meshes){if(!m.visible||m.material.visible===false|| m.frustumCulled&&!fr.intersectsObject(m))continue;
 const indexCount=(m.geometry.index?.count??m.geometry.attributes.position.count);
 if(!indexCount) continue;
 calls++;triangles+=Math.min(indexCount,m.geometry.drawRange.count)/3*(m.count??1);}
 return {calls,triangles};
}
for(let i=0;i<144;i++){
 const p=route(i/24*4000);camera.position.fromArray(p.position);camera.rotation.set(p.pitch,p.yaw,0,'YXZ');camera.updateMatrixWorld(true);
 fr.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
 const stock=tally(),bt=performance.now();controller.begin(camera);const cost=performance.now()-bt;
 const current=tally();
 if(current.calls>stock.calls)throw Error('render proxy increased draws');
 if(i%6===0){
   for(const source of originals){
    if(source.visible)continue;
    const proxy=added.find(p=>p.geometry.index===source.geometry.index);
    if(!proxy)throw Error('unexpected source visibility');
    const {index,attributes}=source.geometry;
    localFr.setFromProjectionMatrix(local.multiplyMatrices(matrix,source.matrixWorld));
    const end=proxy.geometry.drawRange.start+proxy.geometry.drawRange.count;
    for(let k=0;k<index.count;k+=3){
      if(proxy.visible&&k>=proxy.geometry.drawRange.start&&k<end)continue;
      exact++;
      if(!localFr.planes.some(plane=>[k,k+1,k+2].every(j=>plane.distanceToPoint(v.fromBufferAttribute(attributes.position,index.getX(j)))<-.00001))){
       throw Error('Triangle potentially clips '+source.material.name+' '+i+' '+k);
      }
    }
   }
 }
 controller.end();samples.push({id:p.id,stock,current,cost});
}
const median=x=>x.sort((a,b)=>a-b)[Math.floor(x.length/2)];
const avg=(rows,field,key)=>Math.round(rows.reduce((s,r)=>s+r[field][key],0)/rows.length);
for(const id of new Set(samples.map(p=>p.id))){const rows=samples.filter(p=>p.id===id);
 console.log(JSON.stringify({id,draws:[avg(rows,'stock','calls'),avg(rows,'current','calls')],triangles:[avg(rows,'stock','triangles'),avg(rows,'current','triangles')],cpuMs:median(rows.map(r=>r.cost))}));}
console.log(JSON.stringify({prepare,proxyCount:added.length,cameraViews:samples.length,exactOutsideTriangleChecks:exact,medianCpuMs:median(samples.map(r=>r.cost))}));
