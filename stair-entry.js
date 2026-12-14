import {BoxGeometry, Matrix4, Mesh, Uint8BufferAttribute} from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// Both GLBs carry the same diagonal F2 porch. Keep the coordinates and
// material assumptions local to those exports. No permanent map edits.
const supported = new Set([
  'dd9b24c8d628e0aac8775b1f3d6ed13881e957d46869c39babedc2abccd8f5da',
  'd61c2ff1fe8ce791fad3e165a74e39bf0a0a3c1cb1df8f81c4e3c0f63e8d0e66',
]);
const repaired = new WeakSet();
const q = Math.SQRT1_2;
// u: right, d: into the stairwell, relative to the old inset jamb.
const right = (x,z) => (74.285-x-z)*q;
const depth = (x,z) => (z-x-11.16)*q;
const atJamb = (x,y,z) => Math.abs(right(x,z)) < 1.32 && y > 3.58 && y < 6.84 &&
  depth(x,z) > -.2 && depth(x,z) < 1.75;
const trim = new Set([
  'V74 • Дерево дверной коробки', 'V74 • Нержавеющие окантовки',
  'V74 • Навигация лестницы', 'V74 • Красная табличка'
]);

function moveTrim(mesh) {
  const {geometry, material} = mesh;
  const p = geometry.attributes.position;
  let changed = false;
  for (let i=0; i<p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    let du = 0, dd = 0;
    if (material.name === 'skirting') {
      if (y < 3.59 || y > 3.69) continue;
      const u = right(x,z), d = depth(x,z);
      // Two superfluous plinths ran along the landing under the flights.
      // Shorten them to the far divider. End the hall strips at the wood.
      if (((u > -.43 && u < -.4) || (u > -.27 && u < -.23)) && d > -1.2 && d < 4.1) {
        dd = 5.24 + (d+1.2)*.22 - d;
      } else if (d > -1.3 && d < -1.1) {
        if (u > -.34 && u < -.07) du = -.756 + (u+.075)*.5 - u;
        else if (u > 1.11 && u < 1.13) du = -.366;
        else continue;
      } else continue;
    } else {
      if (!atJamb(x,y,z)) continue;
      // Swing leaf sits on the landing side, not inside the new plaster.
      const leaf = material.name === 'V74 • Дерево дверной коробки' && right(x,z)<-.743 &&
        depth(x,z) > 0 && y>3.624 && y<5.753;
      const handle = material.name === 'V74 • Нержавеющие окантовки' && depth(x,z) > 1;
      dd = leaf || handle ? -1.097 : -1.2;
    }
    p.setXYZ(i, x-(du+dd)*q, y, z+(dd-du)*q);
    changed = true;
  }
  if (!changed) return;
  p.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

function moveLetters(mesh) {
  const matrix = new Matrix4();
  for (let i=0; i<mesh.count; i++) {
    mesh.getMatrixAt(i, matrix);
    const m = matrix.elements;
    if (!atJamb(m[12],m[13],m[14])) continue;
    m[12] += 1.2*q;
    m[14] -= 1.2*q;
    mesh.setMatrixAt(i, matrix);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
  }
}

function box(u,h,d,width,height,length,tilt = 0) {
  const geometry = new BoxGeometry(width,height,length,1,height > 2 ? 2 : 1);
  geometry.deleteAttribute('uv'); // same world-space projection as the original walls
  return geometry.rotateZ(tilt).rotateY(-Math.PI/4)
    .translate(31.5625-(u+d)*q, 3.61+h, 42.7225+(d-u)*q);
}

export function repairStairEntry(scene, digest) {
  if (!supported.has(digest) || repaired.has(scene)) return false;
  const materials = new Map(), details = [];
  let partition;
  scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    const {material} = mesh;
    materials.set(material.name, material);
    if (material.name === 'V74 • Стенки лестницы по фото') partition = mesh.geometry;
    if (trim.has(material.name) || material.name === 'skirting' ||
      material.name === 'V74 • Буквы табличек') details.push(mesh);
  });
  if (!partition?.index || !['wall_int','wall_stair','stair','f3_brass_handle','text_black'].every(n => materials.has(n))) return false;
  const {position} = partition.attributes;
  const local = i => atJamb(position.getX(i),position.getY(i),position.getZ(i));
  const indices = partition.index.array, kept = [];
  // The batch also contains another complete stair. Replace only the three
  // floating wall sections and two thin return faces at the printer landing.
  for (let i=0; i<indices.length; i+=3) {
    if (local(indices[i]) && local(indices[i+1]) && local(indices[i+2])) continue;
    kept.push(indices[i],indices[i+1],indices[i+2]);
  }
  if (!kept.length || kept.length === indices.length) return false;
  partition.setIndex(kept);
  for (const mesh of details) {
    if (mesh.isInstancedMesh) moveLetters(mesh);
    else moveTrim(mesh);
  }
  const add = (name, parts) => {
    const geometry = mergeGeometries(parts);
    const material = materials.get(name);
    if (material.vertexColors) {
      // Match the neighbouring GLB plaster's baked floor/middle/ceiling AO.
      const p = geometry.attributes.position;
      const tint = new Uint8BufferAttribute(new Uint8Array(p.count*4), 4, true);
      for (let i=0; i<p.count; i++) {
        const y = p.getY(i);
        const ao = y < 4 ? .67 : y < 5.5 ? .96 : y < 6 ? .95 : .65;
        tint.setXYZW(i, ao, ao, ao, 1);
      }
      geometry.setAttribute('color', tint);
    }
    const mesh = new Mesh(geometry, material);
    mesh.name = 'StairEntry17-' + name;
    scene.add(mesh);
  };
  // Hall face flush with the existing plaster, 1.38 m clear inside the
  // original wood. Full returns meet the existing walls at the first riser.
  add('wall_int', [
    ...[-1,1].map(sign => box(sign*.971,1.075,-1.20,.562,2.17,.158)),
    box(0,2.685,-1.20,2.504,1.05,.158)
  ]);
  add('wall_stair', [-1,1].map(sign => box(sign*1.24,1.6,.305,.10,3.22,2.858)));
  add('stair', [
    box(0,-.019,.3,2.39,.05,2.858),
    box(-.6,-.019,3.245,1.19,.05,3.033)
  ]);
  add('f3_brass_handle', [box(.175,2.313,-1.29,.163,.122,.023)]);
  add('text_black', [
    box(.148,2.313,-1.303,.011,.073,.005),
    box(.139,2.34,-1.303,.023,.010,.005,-.56),
    box(.2,2.345,-1.303,.048,.010,.005),
    box(.208,2.312,-1.303,.011,.071,.005,.36)
  ]);
  repaired.add(scene);
  return true;
}

// The diagonal stairs have ~19 cm treads: a low-FPS sprint can reach
// two risers at once, and an off-axis toe ray can meet the next one before
// the capsule centre. Restrict the allowance to the two packed flights.
export function shortFlight(position) {
  const along = position.z - position.x;
  if (along < 12.5 || along > 18.25 || position.y < 3.5 || position.y > 9.5) return false;
  const across = position.x + position.z;
  return Math.abs(across - 74.285) < 2.25 || Math.abs(across - 34.675) < 2.25;
}

export function shortRiser({point, face, object}) {
  if (object.material?.name !== 'stair' || !face || !shortFlight(point)) return false;
  // Never match a lateral edge, the landing curb, rail, or the soffit.
  if (Math.abs(face.normal.y) > .05 || Math.abs(face.normal.x+face.normal.z) > .06) return false;
  const depth = (point.z - point.x - 11.16)*Math.SQRT1_2;
  if (depth < 1.72 || depth > 4.03) return false;
  const across = point.x + point.z;
  const right = (across > 70 ? 74.285 : 34.675) - across > 0;
  const y = 5.631 + (right ? -1 : 1)*(4.019-depth)*2.02/2.287;
  return Math.abs(y - point.y) < .21;
}
