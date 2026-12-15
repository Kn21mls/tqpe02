import {BoxGeometry, Group, Mesh} from 'three';

// Virtual RC07 only. The opening was verified from walking height on
// both arms of the glazed corner. The fascia runs from the top of the
// existing suspended ceiling to the upper ceiling; never into the room.
export const infoCenterFascia = Object.freeze([
  {name:'side return', min:[68.50,6.69,88.749], max:[69.469,9.35,88.766]},
  {name:'inner return', min:[69.444,6.69,88.749], max:[69.462,9.35,91.103]},
]);
const patched=new WeakSet();

export function closeInfoCenterFascia(scene) {
  if(patched.has(scene))return true;
  let wall;
  scene.traverse(o=>{if(o.isMesh&&!o.isInstancedMesh&&o.material?.name==='wall_class')wall??=o.material;});
  if(!wall)return false;
  const group=new Group();
  group.name='Local RC07 · existing InfoCenter ceiling returns';
  for(const {name,min,max} of infoCenterFascia){
    const geometry=new BoxGeometry(...max.map((x,i)=>x-min[i]));
    const mesh=new Mesh(geometry,wall);
    mesh.position.set(...min.map((x,i)=>(x+max[i])/2));
    mesh.name='InfoCenter · '+name;
    group.add(mesh);
  }
  scene.add(group);
  scene.updateMatrixWorld(true);
  patched.add(scene);
  return true;
}
