import {Box3, BoxGeometry, BufferAttribute, BufferGeometry, Group, Mesh, Vector3} from 'three';
import {pairRoomDoors, splitParts} from './doors.js';
import spec from './structural-library-spec.json' with {type:'json'};
import authored from './structural-library-authored.json' with {type:'json'};

const prepared = new WeakMap();
const shelfMaterials = new Set(['cabinet_oak','Warm porcelain','Club • sunflower','Sage • upholstery']);
for (let i=0;i<6;i++) shelfMaterials.add('V15 • переплёт '+i);
const selection = new Box3(new Vector3(...spec.shelf.min),new Vector3(...spec.shelf.max));

// Select one stock bookshelf, including its loose-looking (but baked) books.
// Do not alter the geometry outside the verified world-space box, even though
// it shares all these materials with nearby furniture.
function prepareShelf(scene) {
  const edits = [];
  const found = new Set();
  scene.updateMatrixWorld(true);
  scene.traverse(mesh => {
    const name = mesh.material?.name;
    if (!mesh.isMesh || mesh.isInstancedMesh || !mesh.geometry.index || !shelfMaterials.has(name)) return;
    const g = mesh.geometry;
    g.computeBoundingBox();
    if (!selection.intersectsBox(g.boundingBox.clone().applyMatrix4(mesh.matrixWorld))) return;
    const ids = new Set();
    for (const part of splitParts(mesh)) {
      if (selection.containsBox(part.bounds.clone().applyMatrix4(mesh.matrixWorld))) {
        for (const i of part.triangles) ids.add(i);
      }
    }
    if (!ids.size) return;
    found.add(name);
    const copy = g.clone();
    const p = copy.attributes.position;
    const origin = mesh.worldToLocal(new Vector3(0,0,0));
    const delta = mesh.worldToLocal(new Vector3(...spec.shelf.delta)).sub(origin);
    for (const i of ids) p.setXYZ(i,p.getX(i)+delta.x,p.getY(i)+delta.y,p.getZ(i)+delta.z);
    p.needsUpdate = true;
    copy.computeBoundingBox();
    copy.computeBoundingSphere();
    edits.push([mesh,copy]);
  });
  return found.size === shelfMaterials.size ? edits : null;
}

// Transplant one complete stock prop as geometry only. Compact the copied
// indices/attributes; neither the original position nor its materials change.
function copyPlant(scene) {
  const p=spec.plant;
  const bounds=new Box3(new Vector3(...p.sourceMin),new Vector3(...p.sourceMax));
  const offset=new Vector3(...p.targetFoot).sub(new Vector3(...p.sourceFoot));
  const want=new Set(p.materials), found=new Set(), copies=[];
  let faces=0;
  scene.traverse(o=>{
    const n=o.material?.name;
    if(!o.isMesh || o.isInstancedMesh || !o.geometry.index || !want.has(n))return;
    const g=o.geometry;
    g.computeBoundingBox();
    if(!bounds.intersectsBox(g.boundingBox.clone().applyMatrix4(o.matrixWorld)))return;
    const remap=new Map(), old=[], indices=[];
    const pos=g.attributes.position, idx=g.index.array, inside=new Uint8Array(pos.count), point=new Vector3();
    for(let i=0;i<pos.count;i++){
      if(bounds.containsPoint(point.fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld)))inside[i]=1;
    }
    for(let t=0;t<idx.length;t+=3){
      const a=idx[t],b=idx[t+1],c=idx[t+2];
      if(!inside[a] || !inside[b] || !inside[c])continue;
      for(let k=t;k<t+3;k++){
        const i=idx[k];
        if(!remap.has(i)){remap.set(i,old.length);old.push(i);}
        indices.push(remap.get(i));
      }
    }
    if(!indices.length)return;
    found.add(n);
    faces+=indices.length/3;
    const geo=new BufferGeometry();
    for(const [key,v] of Object.entries(g.attributes)){
      const dst=new v.array.constructor(old.length*v.itemSize);
      const stride=v.isInterleavedBufferAttribute?v.data.stride:v.itemSize;
      const first=v.isInterleavedBufferAttribute?v.offset:0;
      old.forEach((i,j)=>{for(let k=0;k<v.itemSize;k++)dst[j*v.itemSize+k]=v.array[first+i*stride+k];});
      geo.setAttribute(key,new BufferAttribute(dst,v.itemSize,v.normalized));
    }
    geo.setIndex(indices);
    const mesh=new Mesh(geo,o.material);
    mesh.applyMatrix4(o.matrixWorld);
    mesh.position.add(offset);
    mesh.name='Library · stock planter · '+n;
    copies.push(mesh);
  });
  return found.size===want.size && faces===p.faces ? copies : null;
}

export function fitLibraryEntrance(scene) {
  if (prepared.has(scene)) return prepared.get(scene);
  // The scene owns these exact materials, including its existing texture slots.
  const keep=new Set(['wall_class','V74 • Дерево дверной коробки','kz_door_light','f3_brass_handle','sign_red','text_black','paper_notice']);
  const materials=new Map();
  scene.traverse(o => {
    if (!o.isMesh || !keep.has(o.material?.name)) return;
    const m=o.material;
    if(!materials.has(m.name))materials.set(m.name,m);
  });
  if(materials.size!==keep.size)return null;
  const shelf=prepareShelf(scene), plant=copyPlant(scene);
  if (!shelf || !plant) return null;

  const group = new Group();
  group.name = 'RC07 Library 133';
  const box = (parent,[name,pos,size,mat]) => {
    const mesh=new Mesh(new BoxGeometry(...size),materials.get(mat));
    mesh.name='Library · '+name;
    mesh.position.set(...pos);
    parent.add(mesh);
    return mesh;
  };
  for(const shape of authored.static)box(group,shape);
  group.add(...plant);
  for (const [key,[vertices,triangles]] of Object.entries(authored.sign)) {
    const shape=new BufferGeometry();
    shape.setAttribute('position',new BufferAttribute(new Float32Array(vertices),3));
    shape.setIndex(triangles);
    shape.computeVertexNormals();
    const sign = new Mesh(shape,materials.get(key==='initial'?'sign_red':'text_black'));
    sign.name = 'Library · Welcome to the Library · '+key;
    group.add(sign);
  }

  const leaves=[], link=[];
  for (const {label,side,at,width,shapes} of authored.leaves) {
    const base = new Group();
    base.rotation.y = -side*Math.PI/2;
    base.position.set(...at);
    group.add(base);
    const hinge = new Group();
    hinge.name = 'Library · '+label+' hinge';
    hinge.userData.roomDoor=true;
    base.add(hinge);
    leaves.push(hinge);
    for(const shape of shapes)link.push([box(hinge,shape),hinge]);
    hinge.userData.leafBounds = new Box3(
      new Vector3(.002,spec.door.floorGap,-.024),
      new Vector3(width+(side===1?.018:0),spec.door.height,.024));
  }
  pairRoomDoors(...leaves);
  scene.add(group);
  for (const [mesh,geometry] of shelf) mesh.geometry=geometry;
  scene.updateMatrixWorld(true);
  const data = {group,leaves,link,relocated:shelf.length};
  prepared.set(scene,data);
  return data;
}

export function registerLibraryDoors(hinges,entry) {
  for (const [mesh,hinge] of entry?.link ?? []) hinges.set(mesh,hinge);
}
