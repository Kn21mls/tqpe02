import {isPairedAtriumLeaf} from './doors.js';
import {BoxGeometry, BufferAttribute, Matrix4, Mesh, MeshStandardMaterial, Vector3} from 'three';

// An art-direction offset in the existing virtual asset, not a measured
// building dimension. Keep the existing stair, supports and cinema sightline.
export const lk3RecessDepth = .72;
export const lk3PanelProjection = 2.65;
export const lk3PanelWidthRatio = 1.19;
export const lk3PanelLateralShift = 0;
export const lk3EntranceLateralShift = lk3PanelLateralShift;
const rearSeamU = -5.76;
const fullShiftU = -4.85;
const wallNames = new Set(['wall_int', 'wall_class', 'wall_stair', 'skirting']);
const names = new Set([...wallNames, 'door_oak', 'frame_gold']);
const moved = new WeakSet();

export function lk3Frame(model) {
  const panels = [];
  model.traverse(mesh => {
    if (mesh.isMesh && mesh.material?.name === 'values_panel') panels.push(mesh);
  });
  if (panels.length !== 1) return null;
  const panel = panels[0];
  panel.geometry.computeBoundingBox();
  const size = panel.geometry.boundingBox.clone().applyMatrix4(panel.matrixWorld).getSize(new Vector3());
  if (Math.abs(size.x - 2.617) > .04 || Math.abs(size.y - 2.65) > .04) return null;
  const q = Math.SQRT1_2;
  return {origin: panel.geometry.boundingBox.getCenter(new Vector3()).applyMatrix4(panel.matrixWorld),
    across: new Vector3(q, 0, -q), inward: new Vector3(-q, 0, -q), panel};
}

// Datums of the packed game landing, in its panel-relative axes. Preserve
// the actual stair shell instead of pulling the top corners of its triangles
// together with the door; this is not a measurement from the school plan.
const landingUnderside = -1.535;
const existingStairRun = .29;

function retainStairFaces(geometry, movedPoints, matrixWorld, origin, inward) {
  const toMove = new Set(movedPoints);
  const indices = Array.from(geometry.index.array);
  const copies = new Map();
  const positions = geometry.attributes.position;
  const point = new Vector3();
  for (let face = 0; face < indices.length; face += 3) {
    const corners = indices.slice(face, face + 3);
    if (!corners.some(i => toMove.has(i))) continue;
    const belongsToStair = corners.some(i => {
      point.fromBufferAttribute(positions,i).applyMatrix4(matrixWorld).sub(origin);
      return point.y < landingUnderside || point.dot(inward) > existingStairRun;
    });
    if (!belongsToStair) continue;
    corners.forEach((i, k) => {
      if (!toMove.has(i)) return;
      if (!copies.has(i)) copies.set(i, positions.count + copies.size);
      indices[face + k] = copies.get(i);
    });
  }
  if (!copies.size) return;
  // The two regions meet at the existing visible landing seam. Split the
  // shared corner rather than stretching a face across the two planes.
  // Preserve the exact packed texcoords, normals, and vertex colors.
  for (const [name, source] of Object.entries(geometry.attributes)) {
    const values = new source.array.constructor((source.count + copies.size) * source.itemSize);
    const stride = source.isInterleavedBufferAttribute ? source.data.stride : source.itemSize;
    const offset = source.isInterleavedBufferAttribute ? source.offset : 0;
    const assign = (from, to) => {
      for (let i = 0; i < source.itemSize; i++) values[to * source.itemSize + i] = source.array[from * stride + offset + i];
    };
    for (let i = 0; i < source.count; i++) assign(i,i);
    for (const [from,to] of copies) assign(from,to);
    geometry.setAttribute(name,new BufferAttribute(values,source.itemSize,source.normalized));
  }
  geometry.setIndex(indices);
}

export function recessLk3Entrance(model, doors, {preserveStair = false} = {}) {
  if (moved.has(model)) return false;
  model.updateMatrixWorld(true);
  const frame = lk3Frame(model);
  if (!frame) return false;
  const pair = [...new Set(doors.values())].filter(isPairedAtriumLeaf);
  if (pair.length !== 2) return false;
  const {origin, across, inward} = frame;
  const p = new Vector3(), q = new Vector3(), step = new Vector3();
  const edits = [];
  let wall, floor;
  const trim = [];
  const finishes = new Map();
  model.traverse(mesh => {
    const material = mesh.material?.name;
    if (material === 'floor_f2' && !floor) floor = mesh.material;
    if (material === 'led_rim' && mesh.isMesh && mesh.geometry.index) trim.push(mesh);
    if (material === 'tv_black' || material === 'tv_screen') finishes.set(material,mesh.material);
    if (!mesh.isMesh || doors.has(mesh) || mesh.isInstancedMesh || !names.has(material) || !mesh.geometry.index) return;
    if (preserveStair && material === 'wall_stair') return;
    if (material === 'wall_int' && !wall) wall = mesh.material;
    const a = mesh.geometry.attributes.position;
    const points = [];
    const referenced = new Set(mesh.geometry.index.array);
    for (const id of referenced) {
      p.fromBufferAttribute(a,id).applyMatrix4(mesh.matrixWorld);
      q.copy(p).sub(origin);
      const u=q.dot(across), d=q.dot(inward), h=q.y;
      // Exact packed RC07 jamb, its return wall, finish strips and inlay.
      // The existing room/stair surfaces behind this shallow band are fixed.
      const left = wallNames.has(material) ? -5.76 : -4.775;
      if (u < left || u > -2.078 || d < -.049 || d > .265 || h < -1.545 || h > 1.982) continue;
      if (material === 'frame_gold' && (u < -3.20 || u > -3.12 || h < .115 || h > .19)) continue;
      points.push(id);
    }
    if (points.length) edits.push({mesh,points});
  });
  if (!wall || !edits.some(e=>e.mesh.material.name==='door_oak') || !edits.some(e=>e.mesh.material.name==='wall_int')) return false;
  for (const {mesh,points} of edits) {
    const geometry = mesh.geometry.clone();
    if (preserveStair && wallNames.has(mesh.material.name)) {
      retainStairFaces(geometry, points, mesh.matrixWorld, origin, inward);
    }
    const inverse = new Matrix4().copy(mesh.matrixWorld).invert();
    const a = geometry.attributes.position;
    for (const id of points) {
      p.fromBufferAttribute(a,id);
      step.copy(p).applyMatrix4(mesh.matrixWorld);
      const u=q.copy(step).sub(origin).dot(across);
      // Tie back into the untouched end of the existing virtual rear wall.
      const blend=Math.max(0,Math.min(1,(u-rearSeamU)/(fullShiftU-rearSeamU)));
      step.addScaledVector(inward,lk3RecessDepth)
          .addScaledVector(across,lk3EntranceLateralShift*blend).applyMatrix4(inverse);
      a.setXYZ(id,step.x,step.y,step.z);
    }
    a.needsUpdate = true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    mesh.geometry = geometry;
  }
  for (const hinge of pair) {
    const rest = hinge.parent;
    const dest = rest.getWorldPosition(new Vector3()).addScaledVector(inward,lk3RecessDepth)
      .addScaledVector(across,lk3EntranceLateralShift);
    rest.position.copy(rest.parent.worldToLocal(dest));
    rest.updateMatrix();
    rest.updateMatrixWorld(true);
  }
  // Pull the panel-bearing foreground face up to (but behind) the existing
  // right column. Deepen the reveal in the foreground instead of shifting
  // the back door into the protected stair landing.
  for (const mesh of [frame.panel,...trim]) {
    const geometry = mesh.geometry.clone(), a = geometry.attributes.position;
    const inverse=mesh.matrixWorld.clone().invert();
    for (const i of new Set(geometry.index.array)) {
      p.fromBufferAttribute(a,i).applyMatrix4(mesh.matrixWorld);
      q.copy(p).sub(origin);
      const u=q.dot(across),d=q.dot(inward);
      if (mesh !== frame.panel && (u < -2 || u > 1.98 || Math.abs(d) > .045 || Math.abs(q.y) > 1.43)) continue;
      p.addScaledVector(inward,-lk3PanelProjection)
       .addScaledVector(across,(u+1.85)*(lk3PanelWidthRatio-1)+lk3PanelLateralShift).applyMatrix4(inverse);
      a.setXYZ(i,p.x,p.y,p.z);
    }
    a.needsUpdate=true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    mesh.geometry=geometry;
  }
  const up = new Vector3(0,1,0);
  const basis = new Matrix4().makeBasis(across, up, inward.clone().negate());
  function solid(name,u,h,d,width,height,length,material) {
    const mid=origin.clone().addScaledVector(across,u).addScaledVector(inward,d).addScaledVector(up,h);
    const g=new BoxGeometry(width,height,length).applyMatrix4(basis).translate(mid.x,mid.y,mid.z);
    if (material.vertexColors) {
      const color = new Uint8Array(g.attributes.position.count*4);
      for (let i=0;i<color.length;i+=4) color.set([218,218,218,255],i);
      g.setAttribute('color',new BufferAttribute(color,4,true));
    }
    const mesh = new Mesh(g,material);
    mesh.name = 'RC07 LK3 '+name;
    model.add(mesh);
    return mesh;
  }
  const rightOuter = -lk3PanelProjection+.014, rightInner = lk3RecessDepth+.055;
  // The game's doorway, return, backing and monitor move as one group.
  // This is a local fictional displacement, not a school floor-plan import.
  // The photo is a finish reference only: warm side wall and a cool display
  // face. Reuse the game's display texture and preserve the current routes.
  const sideFinish=new MeshStandardMaterial({name:'LK3 warm plaster',color:0xb9a583,emissive:0xb9a583,emissiveIntensity:.52,roughness:.91});
  const displayFinish=new MeshStandardMaterial({name:'LK3 cool display backing',color:0xccd9dc,emissive:0xccd9dc,emissiveIntensity:.54,roughness:.79});
  const artwork=frame.panel.material;
  if(artwork.emissive && artwork.map){
    artwork.emissive.set(0xffffff);
    artwork.emissiveMap=artwork.map;
    artwork.emissiveIntensity=.45;
    artwork.needsUpdate=true;
  }
  const shift=lk3EntranceLateralShift;
  solid('panel return',-2.02+shift,-.056,(rightOuter+rightInner)*.5,.14,2.94,rightInner-rightOuter,sideFinish);
  const panelRight=-1.85+3.7*lk3PanelWidthRatio+.075;
  const panelLeft=-1.956, panelBack=.104, panelFront=-lk3PanelProjection+.018;
  solid('panel backing',(panelLeft+panelRight)*.5+shift,-.056,(panelBack+panelFront)*.5,panelRight-panelLeft,2.94,panelBack-panelFront,displayFinish);
  // Continue the rear seating wall to the left before closing its hidden end.
  // No near-jamb left wing protrudes into the long approach.
  // Keep the outside edge fixed; trim the inside end away from the shifted jamb.
  solid('left continuation',-5.54,-.056,lk3RecessDepth+.134,.77,2.94,.16,wall);
  solid('remote wall closure',-5.94,-.056,(lk3RecessDepth+.18)*.5,.12,2.94,lk3RecessDepth+.16,wall);
  // Keep the overlapping threshold cap a few millimetres above the source
  // floor so the two surfaces do not compete in the depth buffer.
  if(floor) solid('threshold floor',-3.79+shift,-1.529,(lk3RecessDepth-.12)*.5,3.46,.028,lk3RecessDepth+.12,floor);
  // Close the hairline along the foot of the two new wall faces with a
  // narrow plinth; the doorway and its existing sill remain untouched.
  const plinth=new MeshStandardMaterial({name:'LK3 neutral skirting',color:0x9b9787,
    emissive:0x9b9787,emissiveIntensity:.41,roughness:.86});
  solid('side skirting',-2.02+shift,-1.492,(rightOuter+rightInner)*.5,.152,.108,rightInner-rightOuter,plinth);
  // Recreate the off wall-mounted monitor with the game's own finishes.
  // The reference's screen is on the side return, beside the jamb, and the
  // separate hanging monitor in the atrium is deliberately left alone.
  const bodyMaterial = finishes.get('tv_black') ?? new MeshStandardMaterial({name:'LK3 monitor housing',color:0x17191b,roughness:.49});
  const screenMaterial = finishes.get('tv_screen') ?? new MeshStandardMaterial({name:'LK3 monitor off screen',color:0x080b0e,roughness:.39});
  const monitor = (name, u, h, d, width, height, length, material) => {
    const at = origin.clone().addScaledVector(across,u+shift).addScaledVector(up,h).addScaledVector(inward,d);
    const geometry = new BoxGeometry(width,height,length).applyMatrix4(basis).translate(at.x,at.y,at.z);
    const mesh = new Mesh(geometry,material);
    mesh.name = 'RC07 LK3 '+name;
    model.add(mesh);
  };
  monitor('wall monitor bracket',-2.076,.646,-1.08,.025,.205,.32,bodyMaterial);
  monitor('wall monitor case',-2.089,.648,-1.08,.025,.486,.802,bodyMaterial);
  monitor('wall monitor screen',-2.105,.653,-1.08,.008,.444,.762,screenMaterial);
  moved.add(model);
  model.updateMatrixWorld(true);
  return true;
}
