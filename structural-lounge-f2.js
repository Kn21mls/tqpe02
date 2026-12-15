import {BoxGeometry, BufferAttribute, Group, Matrix4, Mesh, Vector3} from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {splitParts} from './doors.js';

// Authoring frame for the diagonal lounge. No coordinates are rounded back
// through the GLB's original quantizer; keep the two seats exactly opposite.
const lounge = new Matrix4().makeRotationY(Math.PI/4).setPosition(66.6, 3.6, 26.75);
const world = (u, h, v) => new Vector3(u, h, v).applyMatrix4(lounge);
const patched = new WeakSet();
const identity = new Matrix4();
const center = p => p.bounds.getCenter(new Vector3());
const align = (u,v) => pieces => {
  const bounds = pieces[0].bounds.clone();
  for (const p of pieces) bounds.union(p.bounds);
  const c = bounds.getCenter(new Vector3());
  return world(u, 0, v).sub(c).setY(0);
};

// Called once on the unbatched RC07 scene, before prop discovery, locker
// splitting or collision extraction. Never transfer the patch to a legacy map.
export function restoreLoungeF2(scene) {
  if (patched.has(scene)) return true;
  scene.updateMatrixWorld(true);
  const geometry = new Map(), meshByName = new Map(), parts = new Map();
  scene.traverse(m => {
    if (m.isMesh && !m.isInstancedMesh)
      meshByName.set(m.name, meshByName.has(m.name) ? null : m);
  });
  function stock(name, material) {
    const m = meshByName.get(name);
    return m?.material?.name === material && m.geometry.index && m.matrixWorld.equals(identity) ? m : null;
  }
  const wall = stock('mesh_9_24','wall_int'), trim = stock('mesh_0_31','skirting');
  if (!wall || !trim || !scene.matrixWorld.equals(identity)) return false;
  function get(m) {
    if (!parts.has(m)) parts.set(m,splitParts(m));
    return parts.get(m);
  }
  // Stage all edits so a missing source part cannot leave an incomplete
  // scene. Each splitParts component owns its entire set of indexed vertices.
  function edit(m, operations) {
    const g = m.geometry.clone(), p = g.attributes.position, drop = new Set();
    for (const [pieces, delta] of operations) {
      const ids = new Set();
      for (const part of pieces) for (const i of part.triangles) ids.add(i);
      for (const i of ids) {
        if (delta === null) drop.add(i);
        else if (typeof delta === 'function') delta(p,i);
        else p.setXYZ(i,p.getX(i)+delta.x,p.getY(i)+delta.y,p.getZ(i)+delta.z);
      }
    }
    if (drop.size) g.setIndex(Array.from(g.index.array).filter(i=>!drop.has(i)));
    g.computeBoundingBox(); g.computeBoundingSphere();
    geometry.set(m,g);
  }

  // The marked pocket contains two intersecting banks under the transoms.
  // Select by complete shell/panel centres, not ordinals: another independent
  // repair may have removed a pair of lockers in a different part of the map.
  for (const [name,material,count] of [
    ['mesh_9_82','locker_steel',5], ['mesh_9_83','locker_door',11],
    ['mesh_9_84','locker_door_1',2], ['mesh_9_85','locker_door_2',1],
  ]) {
    const m = stock(name,material);
    if (!m) return false;
    const bank = get(m).filter(part => {
      const {x,y,z} = center(part);
      return x>103.1 && x<106.15 && y>4.53 && y<4.54 && z>63.2 && z<65.98;
    });
    if (bank.length !== count) return false;
    edit(m,[[bank,null]]);
  }

  // The existing plaster fascia stops 0.30 m above the suspended ceiling.
  // Lengthen just these two edges rather than sealing the high atrium.
  const fascia = stock('mesh_28_9','column_white_plaster');
  if (!fascia) return false;
  const edges = get(fascia).slice(1,3);
  if (edges.length !== 2 || edges.some(p=>p.triangles.length!==36 || Math.abs(p.bounds.min.y-6.8984)>.001)) return false;
  edit(fascia,[[edges,(p,i)=>{if (p.getY(i)<6.90) p.setY(i,6.5984);}]]);

  const seats = stock('mesh_9_88','leather_red'), legs = stock('mesh_9_89','steel_legs');
  const black = stock('mesh_9_87','leather_black2'), tables = stock('mesh_9_90','table_white');
  const portrait = stock('mesh_9_94','portrait_0'), frames = stock('mesh_9_99','frame_gold');
  const bags = stock('mesh_4','bag_black'), navy = stock('mesh_4_1','bag_navy');
  if (!seats || !legs || !black || !tables || !portrait || !frames || !bags || !navy) return false;
  for (const [m,count] of [[seats,24],[legs,64],[black,31],[tables,12],[portrait,1],[frames,12],[bags,3],[navy,1]])
    if (get(m).length !== count) return false;
  // Three red sofas form an open U facing the dark sofa and portrait.
  // Move every cushion and all four feet in a single rigid translation.
  const seating = [], feet = [];
  for (const [i,target] of [[0,null],[1,[-.17,1.03]],[2,[1.52,-.70]],[3,[-1.86,-.70]]]) {
    const pieces = get(seats).slice(i*6,i*6+6);
    const delta = target ? align(...target)(pieces) : null;
    seating.push([pieces,delta]); feet.push([get(legs).slice(i*4,i*4+4),delta]);
  }
  edit(seats,seating);
  const projection = 1.24;
  const forward = new Vector3(projection*Math.SQRT1_2,0,projection*Math.SQRT1_2);
  edit(legs,[...feet,[get(legs).slice(16,20),forward]]);
  edit(black,[[get(black).slice(0,6),forward]]);
  edit(portrait,[[get(portrait),forward]]);
  edit(frames,[[get(frames).slice(0,2),forward]]);
  edit(tables,[-.725,.385].map((u,i)=>{
    const pieces = get(tables).slice(i*6,i*6+6);
    return [pieces,align(u,-.60)(pieces)];
  }));
  const placeBag = (part,u,v) => [[part],align(u,v)([part]).setY(4.04004-part.bounds.min.y)];
  edit(bags,[placeBag(get(bags)[0],1.46,-1.12),placeBag(get(bags)[1],-1.79,-.78),placeBag(get(bags)[2],1.46,-.32)]);
  edit(navy,[placeBag(get(navy)[0],.22,.97)]);

  // Geometry in map coordinates with the original vertex AO/material model.
  // Batch like finishes; no extra lights, textures, timers or per-frame work.
  const solids = new Map();
  function box(source, c, w, h, d, angle) {
    const g = new BoxGeometry(w,h,d).rotateY(angle).translate(c.x,c.y,c.z);
    g.deleteAttribute('uv');
    if (source.material.vertexColors) {
      const p = g.attributes.position, rgba = new Uint8Array(4*p.count);
      for (let j=0;j<p.count;j++) {
        const light = p.getY(j)>c.y ? 188 : 143;
        rgba.set([light,light,light,255],j*4);
      }
      g.setAttribute('color',new BufferAttribute(rgba,4,true));
    }
    if (!solids.has(source)) solids.set(source,[]);
    solids.get(source).push(g);
  }
  // Front face flush with both adjoining jambs, with thickness to the
  // inside of the old recess. No extension across either doorway.
  const start = new Vector3(105.4609,0,62.953), end = new Vector3(106.4766,0,66);
  const length = start.distanceTo(end), face = start.clone().lerp(end,.5);
  const angle = Math.atan2(end.x-start.x,end.z-start.z);
  const normal = new Vector3(Math.cos(angle),0,-Math.sin(angle));
  box(wall,face.clone().addScaledVector(normal,-.07).setY(5.2),.14,3.205,length+.045,angle);
  box(trim,face.clone().addScaledVector(normal,.008).setY(3.64),.024,.08,length+.02,angle);

  // A projecting portrait wall, short side returns and a free-standing pier.
  // Its front finishes behind the existing paired ceiling lights.
  function pilaster(u, v, w, d) {
    box(wall,world(u,1.50,v),w,3.005,d,Math.PI/4);
    box(trim,world(u,.040,v),w+.024,.08,d+.024,Math.PI/4);
  }
  pilaster(-.17,-6.766+projection/2-.01,2.58,projection+.02);
  pilaster(2.10,-3.70,.38,.38);
  const group = new Group();
  group.name = 'RC07 Lounge F2';
  for (const [source,blocks] of solids) {
    const merged = mergeGeometries(blocks);
    if (!merged) return false;
    const mesh = new Mesh(merged,source.material);
    mesh.name = group.name + ' ' + source.material.name;
    group.add(mesh);
  }
  for (const [m,g] of geometry) m.geometry = g;
  scene.add(group);
  patched.add(scene);
  return true;
}
