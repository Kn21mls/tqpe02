import {BoxGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Vector3} from 'three';
import {splitParts} from './doors.js';
import {restoreTableNet} from './rc07-net.js';

// For the digest-pinned RC07 mesh only. Blender packs unrelated objects by
// material; these static batches store world positions. In the 45° classroom
// frame x+z runs along the wall and x-z is its unnormalised depth.
const boardMaterials = new Set(['brown', 'panel', 'wheat', 'yellow']);
const displayMaterials = new Set([
  'aluminium', 'plastic_white',
  'f3 • f3_graphs_trig', 'f3 • f3_sign_graphs_ru',
  'f3 • f3_graphs_exp', 'f3 • f3_sign_graphs_kz',
  'f3 • f3_graphs_hyp', 'f3 • f3_sign_graphs_en'
]);

function repositionFixtures(mesh) {
  const board = boardMaterials.has(mesh.material.name);
  const heater = mesh.material.name === 'radiator_white';
  const curtain = mesh.material.name === 'curtain_cream';
  if (!board && !heater && !curtain && !displayMaterials.has(mesh.material.name)) return;
  const {geometry} = mesh;
  const {position} = geometry.attributes;
  let moved = false;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const along = x + z, depth = x - z;
    if (board) {
      // Room 305: backplate, cork, pins, arc and scale. Seat the back
      // at the plaster, moving 40.33 cm without catching the next ruler.
      if (along < 81.12 || along > 82.08 || y < 8.39 || y > 9.55 ||
          depth < -4.89 || depth > -4.74) continue;
      const offset = (-5.4453125 - (-4.875)) / 2;
      position.setXYZ(i, x + offset, y, z - offset);
    } else if (heater) {
      // F2: the left radiator spans the doorway. Space both units along
      // the available wall between the door frame and the next corner.
      if (along < 93.26 || along > 102.9 || y < 3.74 || y > 4.36 ||
          depth < 47.20 || depth > 47.34) continue;
      const offset = along < 98 ? .55 : .25;
      position.setXYZ(i, x + offset, y, z + offset);
    } else if (curtain) {
      // Let the four drapes hang in front of, not through, the radiators.
      if (along < 95.18 || along > 102.98 || y < 3.64 || y > 6.61 ||
          depth < 47.26 || depth > 47.32) continue;
      position.setXYZ(i, x + .04, y, z - .04);
    } else {
      // Two graph displays span the MO and 306 door openings. Slide the
      // three displays, including their legends and frames, onto free wall.
      if (along < 49.1 || along > 62.62 || y < 8.52 || y > 10.04 ||
          depth < -9.36 || depth > -9.27) continue;
      const offset = along < 58 ? -1.125 : 1.125;
      position.setXYZ(i, x + offset, y, z + offset);
    }
    moved = true;
  }
  if (!moved) return;
  position.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

function extendSeatBases(mesh) {
  // Only the auditorium's 18 × 32 × 25 cm steel posts. Their bottoms
  // miss the treads by up to 16 mm, their tops the cushions by 36 mm.
  if (mesh.material.name !== 'steel_black') return;
  const matrix = new Matrix4(), center = new Vector3();
  let changed = false;
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix);
    const e = matrix.elements;
    if (Math.abs(e[0] - .18) > .001 || Math.abs(e[5] - .32) > .001 ||
        Math.abs(e[10] - .25) > .001) continue;
    mesh.geometry.boundingBox.getCenter(center).applyMatrix4(matrix);
    if (center.x < 123.9 || center.x > 136 || center.z < 77.7 || center.z > 90.9) continue;
    e[5] = .376;
    e[13] += .011;
    mesh.setMatrixAt(i, matrix);
    changed = true;
  }
  if (!changed) return;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
}

// Each freestanding classroom board has four posts, but no attachment
// between the panel and posts. Add two crossbars per board in one draw.
function collectBraces(mesh, braces) {
  if (mesh.material.name !== 'chalkboard.001') return;
  for (const {bounds, points} of splitParts(mesh)) {
    const size = bounds.getSize(new Vector3());
    if (bounds.min.y > 6 || Math.abs(Math.hypot(size.x, size.z) - 2.04) > .06 ||
        Math.abs(size.y - 1.2) > .02) continue;
    const center = bounds.getCenter(new Vector3());
    const corner = points[0];
    // The boards are aligned on 45° increments. The fitted posts sit
    // one metre either side of centre and 28–32 cm off the board plane.
    const step = Math.PI / 4;
    const angle = Math.round(Math.atan2(corner.z - center.z, corner.x - center.x) / step) * step;
    for (const side of [-1, 1]) {
      braces.push(new Matrix4().makeRotationY(-angle).setPosition(
        center.x + side * Math.cos(angle), center.y, center.z + side * Math.sin(angle)));
    }
  }
}

const repaired = new WeakSet();

export function repairRC07Fixtures(root) {
  if (repaired.has(root)) return;
  const braces = [];
  let net, markings;
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    if (mesh.isInstancedMesh) return extendSeatBases(mesh);
    if (mesh.material.name === '77 · Сетка • тёмный шнур') net = mesh;
    if (mesh.material.name === '77 · Теннисная разметка') markings = mesh;
    repositionFixtures(mesh);
    collectBraces(mesh, braces);
  });
  restoreTableNet(net, markings);
  if (braces.length) {
    const steel = new MeshStandardMaterial({color: 0x36393b, roughness: .6, metalness: .35});
    steel.name = 'rc07_board_brace';
    const mesh = new InstancedMesh(new BoxGeometry(.04, .04, .66), steel, braces.length);
    mesh.name = 'rc07_board_braces';
    braces.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    root.add(mesh);
  }
  repaired.add(root);
}
