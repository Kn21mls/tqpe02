import {pairedRoomLeaf} from './doors.js';
import {BoxGeometry, BufferAttribute, Matrix4, Mesh, MeshStandardMaterial, Vector3} from 'three';

// An art-direction offset in the existing virtual asset, not a measured
// building dimension. Keep the values panel, stairs and surrounding layout.
export const lk3RecessDepth = .72;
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
    across: new Vector3(q, 0, -q), inward: new Vector3(-q, 0, -q)};
}

export function recessLk3Entrance(model, doors) {
  if (moved.has(model)) return false;
  model.updateMatrixWorld(true);
  const frame = lk3Frame(model);
  if (!frame) return false;
  const pair = [...new Set(doors.values())].filter(pairedRoomLeaf);
  if (pair.length !== 2) return false;
  const {origin, across, inward} = frame;
  const p = new Vector3(), q = new Vector3(), step = new Vector3();
  const edits = [];
  let wall;
  const finishes = new Map();
  model.traverse(mesh => {
    const material = mesh.material?.name;
    if (material === 'tv_black' || material === 'tv_screen') finishes.set(material,mesh.material);
    if (!mesh.isMesh || doors.has(mesh) || mesh.isInstancedMesh || !names.has(material) || !mesh.geometry.index) return;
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
      if (u < -4.775 || u > -2.078 || d < -.049 || d > .265 || h < -1.545 || h > 1.982) continue;
      if (material === 'frame_gold' && (u < -3.20 || u > -3.12 || h < .115 || h > .19)) continue;
      points.push(id);
    }
    if (points.length) edits.push({mesh,points});
  });
  if (!wall || !edits.some(e=>e.mesh.material.name==='door_oak') || !edits.some(e=>e.mesh.material.name==='wall_int')) return false;
  for (const {mesh,points} of edits) {
    const geometry = mesh.geometry.clone();
    const inverse = new Matrix4().copy(mesh.matrixWorld).invert();
    const a = geometry.attributes.position;
    for (const id of points) {
      p.fromBufferAttribute(a,id);
      step.copy(p).applyMatrix4(mesh.matrixWorld).addScaledVector(inward,lk3RecessDepth).applyMatrix4(inverse);
      a.setXYZ(id,step.x,step.y,step.z);
    }
    a.needsUpdate = true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    mesh.geometry = geometry;
  }
  for (const hinge of pair) {
    const rest = hinge.parent;
    const dest = rest.getWorldPosition(new Vector3()).addScaledVector(inward,lk3RecessDepth);
    rest.position.copy(rest.parent.worldToLocal(dest));
    rest.updateMatrix();
    rest.updateMatrixWorld(true);
  }
  // Solid short returns tie the relocated wall into the untouched panel
  // corner and neighboring wall without placing colliders across the opening.
  const up = new Vector3(0,1,0);
  const basis = new Matrix4().makeBasis(across, up, inward.clone().negate());
  for (const [name,u,width] of [['panel return',-2.02,.14],['wall return',-4.776,.11]]) {
    const mid = origin.clone().addScaledVector(across,u).addScaledVector(inward,lk3RecessDepth*.5+.085).addScaledVector(up,-.065);
    const g = new BoxGeometry(width,2.94,lk3RecessDepth+.13).applyMatrix4(basis).translate(mid.x,mid.y,mid.z);
    if (wall.vertexColors) {
      const color = new Uint8Array(g.attributes.position.count*4);
      for (let i=0;i<color.length;i+=4) color.set([218,218,218,255],i);
      g.setAttribute('color',new BufferAttribute(color,4,true));
    }
    const mesh = new Mesh(g,wall);
    mesh.name='RC07 LK3 '+name;
    model.add(mesh);
  }
  // Recreate the off wall-mounted monitor with the game's own finishes.
  // The reference's screen is on the side return, beside the jamb, and the
  // separate hanging monitor in the atrium is deliberately left alone.
  const bodyMaterial = finishes.get('tv_black') ?? new MeshStandardMaterial({name:'LK3 monitor housing',color:0x17191b,roughness:.49});
  const screenMaterial = finishes.get('tv_screen') ?? new MeshStandardMaterial({name:'LK3 monitor off screen',color:0x080b0e,roughness:.39});
  const monitor = (name, u, h, d, width, height, length, material) => {
    const at = origin.clone().addScaledVector(across,u).addScaledVector(up,h).addScaledVector(inward,d);
    const geometry = new BoxGeometry(width,height,length).applyMatrix4(basis).translate(at.x,at.y,at.z);
    const mesh = new Mesh(geometry,material);
    mesh.name = 'RC07 LK3 '+name;
    model.add(mesh);
  };
  monitor('wall monitor bracket',-2.076,.756,.435,.025,.205,.32,bodyMaterial);
  monitor('wall monitor case',-2.089,.758,.435,.025,.386,.656,bodyMaterial);
  monitor('wall monitor screen',-2.105,.763,.435,.008,.352,.621,screenMaterial);
  moved.add(model);
  model.updateMatrixWorld(true);
  return true;
}
