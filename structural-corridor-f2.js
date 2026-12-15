import {Box3, Vector3} from 'three';
import {splitParts} from './doors.js';

// A short obstructed threshold, not all tables in the resource room.
// The four complete folding stations overlap the reviewed passage.
const opening = new Box3(new Vector3(68.94,4.33,79.60),new Vector3(70.15,5.40,85.18));
const stock = new Map([
  ['mesh_9_43',['folding_white',4,3072]],
  ['mesh_9_49',['folding_white',8,1536]],
  ['mesh_9_51',['laptop_screen',3,6]],
  ['mesh_9_52',['laptop_screen_blue',1,2]],
  ['mesh_9_53',['laptop_body',4,56]],
  ['mesh_9_75',['folding_leg',32,640]],
]);
const edited=new WeakSet();

export function clearF2CorridorBlocker(scene) {
  if(edited.has(scene))return true;
  scene.updateMatrixWorld(true);
  const targets=new Map(), chosen=new Map();
  scene.traverse(o=>{if(o.isMesh&&!o.isInstancedMesh&&stock.has(o.name))targets.set(o.name,targets.has(o.name)?null:o);});
  if(targets.size!==stock.size)return false;
  for(const [name,[material,count,faces]] of stock) {
    const mesh=targets.get(name);
    if(!mesh || mesh.material?.name!==material || !mesh.geometry.index)return false;
    const all=splitParts(mesh), drop=[];
    for(const part of all) {
      const world=part.bounds.clone().applyMatrix4(mesh.matrixWorld);
      if(opening.containsPoint(world.getCenter(new Vector3()))) drop.push(part);
    }
    if(drop.length!==count || drop.reduce((n,p)=>n+p.triangles.length,0)!==faces*3)return false;
    // Do not reorder surviving source triangle IDs relative to one another.
    const mark=new Map();
    for(const part of drop)for(let i=0;i<part.triangles.length;i+=3){
      const a=part.triangles[i],b=part.triangles[i+1],c=part.triangles[i+2];
      const key=a+':'+b+':'+c;mark.set(key,(mark.get(key)||0)+1);
    }
    const index=mesh.geometry.index.array,out=[];
    for(let i=0;i<index.length;i+=3){
      const a=index[i],b=index[i+1],c=index[i+2],key=a+':'+b+':'+c,n=mark.get(key)||0;
      if(n)mark.set(key,n-1); else out.push(a,b,c);
    }
    if(out.length!==index.length-faces*3)return false;
    const g=mesh.geometry.clone();
    g.setIndex(out);
    chosen.set(mesh,g);
  }
  for(const [mesh,g] of chosen)mesh.geometry=g;
  edited.add(scene);
  return true;
}
