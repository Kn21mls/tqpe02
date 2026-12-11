import {readFileSync} from 'node:fs';
import {loadMapScene} from './check_map_geometry.js';
import {DoorSwings, installDoors} from '../doors.js';
import {Frustum, Matrix4, PerspectiveCamera, Vector3} from 'three';
const map=JSON.parse(readFileSync(new URL('../dist/school-map.json', import.meta.url)));
const nav=JSON.parse(readFileSync(new URL('../dist/maps/nav-v1-'+map.version+'.json', import.meta.url)));
const packed=readFileSync(new URL('../dist/'+map.geometry.url, import.meta.url));
const routes=[nav.tasks[0],nav.tasks[1],nav.tasks[2],nav.hunter].map(end=>{
  const queue=[0], parents=new Map([[0,null]]);
  for(const current of queue)for(const next of nav.links[current])if(!parents.has(next)){parents.set(next,current);queue.push(next);}
  const result=[];for(let at=end;at!==null;at=parents.get(at))result.unshift(at);
  return result;
});
const camera=new PerspectiveCamera(72,1.5,.1,350), tmp=new Matrix4();
const view=new Vector3(),dir=new Vector3();
const frames=routes.map(route=>route.slice(0,-1).map((from,i)=>{
 const next=route[i+1];
 view.fromArray(nav.nodes[from],2).y+=1.6;dir.fromArray(nav.nodes[next],2).sub(view).setY(0).normalize();
 camera.position.copy(view);camera.lookAt(dir.add(view));camera.updateMatrixWorld(true);
 return new Frustum().setFromProjectionMatrix(tmp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
}));
const median=xs=>xs.sort((a,b)=>a-b)[Math.floor(xs.length/2)];
async function measure(useBounds){
 const scene=await loadMapScene(packed), doors=installDoors(scene,{extended:true}), data=[];
 scene.updateMatrixWorld(true);
 scene.traverse(m=>{if(m.isMesh){if(!useBounds&&doors.has(m)) m.geometry.boundingSphere=null;
   const n=(m.geometry.index?.count??m.geometry.attributes.position.count)/3*(m.count??1); data.push({m,n});}});
 const swings=new DoorSwings(),v=new Vector3();
 if(useBounds){
   let checked=0, excess=0;
   for(const angle of [0,.11,.29,.47,.72,.91,1]){
     for(const hinge of new Set(doors.values())){
       hinge.rotation.y=angle*Math.PI/2;hinge.updateMatrixWorld(true);
     }
     for(const m of doors.keys()){
       const s=m.geometry.boundingSphere.clone().applyMatrix4(m.matrixWorld), i=m.geometry.index;
       for(let j=0;j<i.count;j++){
         v.fromBufferAttribute(m.geometry.attributes.position,i.getX(j)).applyMatrix4(m.matrixWorld);
         excess=Math.max(excess,v.distanceTo(s.center)-s.radius);checked++;
       }
     }
   }
   if(excess>1e-6)throw Error('A reported sphere clips mapped vertex by '+excess);
   console.log({doorVerticesAcrossRotations:checked,maxClippingMetres:excess});
   for(const hinge of new Set(doors.values()))swings.setOpen(hinge,false,true);
 }
 return frames.map((route,index)=>{
   function sample(){
     let triangles=0,calls=0;
     for(const fr of route)for(const {m,n} of data)if(fr.intersectsObject(m)){triangles+=n;calls++;}
     return {calls:calls/route.length,triangles:triangles/route.length};
   }
   const counts=sample(), runs=[];
   for(let round=0;round<15;round++){const start=performance.now();sample();runs.push((performance.now()-start)/route.length);}
   return {route:index+1,frames:route.length,...counts,frustumMedianCpuMsPerView:median(runs)};
 });
}
console.log(JSON.stringify({base:await measure(false),tight:await measure(true)}));
