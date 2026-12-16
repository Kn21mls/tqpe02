import {
  DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, ShaderMaterial, Vector3,
} from 'three';

const loungeOrigin = {x: 66.6, y: 3.6, z: 26.75};
const axes = Math.SQRT1_2;
const rc07 = '93dc77f6a176cd26f91ac7544fde2fa4b365791fca557e3a5283ac6f12d108d6';

export function loungeContactCandidates(entries, mapVersion) {
  if (mapVersion !== rc07) return [];
  return entries.filter(({centre, family, size}) => {
    const dx = centre.x - loungeOrigin.x, dz = centre.z - loungeOrigin.z;
    const u = axes * (dx - dz), v = axes * (dx + dz);
    return (family === 'sofa' || family === 'desk') && centre.y > 3.65 && centre.y < 4.65
      && Math.abs(u) < 3.2 && v > -7 && v < 2 && size.x < 3.25 && size.z < 3.25;
  }).slice(0, 12);
}

export function loungeContactFootprint(entry) {
  // Measure the authored geometry on the lounge axes, not the diagonal world AABB.
  let left = Infinity, right = -Infinity, front = Infinity, back = -Infinity;
  const p = new Vector3();
  for (const part of entry.parts) for (const vertex of part.local) {
    p.copy(vertex).applyMatrix4(part.matrix);
    const u = axes * (p.x - p.z), v = axes * (p.x + p.z);
    left = Math.min(left, u); right = Math.max(right, u);
    front = Math.min(front, v); back = Math.max(back, v);
  }
  if (!Number.isFinite(left) || right - left < .18 || back - front < .18) return null;
  const width = right - left, depth = back - front;
  const contacts = [];
  // Use the actual narrow geometry pieces meeting the floor, not four guessed corners.
  for (const {box} of entry.parts) {
    if (!box || Math.abs(box.min.y - entry.box.min.y) > .02) continue;
    const size = box.getSize(p);
    if (size.x > .21 || size.z > .21 || size.y < .024) continue;
    box.getCenter(p).sub(entry.home);
    const u = .5 + axes * (p.x - p.z) / (width * 1.06);
    const v = .5 - axes * (p.x + p.z) / (depth * 1.08);
    if (u >= 0 && u <= 1 && v >= 0 && v <= 1 && !contacts.some(([a, b]) => Math.hypot(u-a, v-b) < .04))
      contacts.push([u, v]);
    if (contacts.length === 4) break;
  }
  return {width, depth, contacts};
}

export function createLoungeContact(scene, candidates, ground) {
  const slots = candidates.map(entry => ({entry, footprint: loungeContactFootprint(entry)}))
    .filter(slot => slot.footprint);
  if (!slots.length) return null;
  const geometry = new PlaneGeometry(1, 1).rotateX(-Math.PI * .5);
  const contactsA = new InstancedBufferAttribute(new Float32Array(slots.length * 4), 4).setUsage(DynamicDrawUsage);
  const contactsB = new InstancedBufferAttribute(new Float32Array(slots.length * 4), 4).setUsage(DynamicDrawUsage);
  const contactScale = new InstancedBufferAttribute(new Float32Array(slots.length * 2), 2).setUsage(DynamicDrawUsage);
  geometry.setAttribute('contactA', contactsA);
  geometry.setAttribute('contactB', contactsB);
  geometry.setAttribute('contactScale', contactScale);
  const material = new ShaderMaterial({
    vertexShader: `
      attribute vec4 contactA, contactB;
      attribute vec2 contactScale;
      varying vec2 shadeUv, scale;
      varying vec4 feetA, feetB;
      void main() {
        shadeUv = uv;
        feetA = contactA;
        feetB = contactB;
        scale = contactScale;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 shadeUv, scale;
      varying vec4 feetA, feetB;
      float foot(vec2 center) {
        return 1.0 - smoothstep(0.14, 1.0, length((shadeUv - center) * scale));
      }
      void main() {
        vec2 corner = abs(shadeUv * 2.0 - 1.0);
        float shape = pow(pow(corner.x, 4.0) + pow(corner.y, 4.0), 0.25);
        float small = max(max(foot(feetA.xy), foot(feetA.zw)), max(foot(feetB.xy), foot(feetB.zw)));
        float broad = 0.225 * (1.0 - smoothstep(0.26, 0.98, shape));
        gl_FragColor = vec4(0.0, 0.0, 0.0, broad + 0.19 * small * (1.0 - broad));
      }
    `,
    depthWrite: false, transparent: true, toneMapped: false,
  });
  const shade = new InstancedMesh(geometry, material, slots.length);
  shade.name = 'Lounge furniture ground contact';
  shade.count = 0;
  shade.frustumCulled = false; // Proximity below bounds this single draw.
  shade.instanceMatrix.setUsage(DynamicDrawUsage);
  scene.add(shade);
  const transform = new Matrix4(), extent = new Vector3();
  function update(eye) {
    if (Math.abs(eye.y - loungeOrigin.y) > 2.35
      || Math.hypot(eye.x - loungeOrigin.x, eye.z - loungeOrigin.z) > 13) {
      const changed = shade.count > 0;
      shade.count = 0;
      return changed;
    }
    let count = 0, changed = false;
    for (const slot of slots) {
      const {entry, footprint} = slot, mesh = entry.prop?.mesh, p = mesh?.position ?? entry.home;
      const q = mesh?.quaternion;
      if (q && q.x * q.x + q.z * q.z > .0076) { slot.index = -1; continue; } // >10° tilt
      const bottom = p.y - entry.size.y * .5;
      if (!slot.probe || Math.abs(p.x - slot.probe.x) > .05 || Math.abs(p.z - slot.probe.z) > .05
        || Math.abs(bottom - slot.probe.bottom) > .028 || slot.probe.floor == null) {
        // Even a miss is cached; newly streamed support can retry at low rate.
        if (slot.probe?.floor == null && slot.retry != null && performance.now() < slot.retry
          && Math.abs(p.x - slot.probe.x) < .05 && Math.abs(p.z - slot.probe.z) < .05
          && Math.abs(bottom - slot.probe.bottom) < .028) { slot.index = -1; continue; }
        slot.probe = {x: p.x, z: p.z, bottom, floor: ground(p.x, bottom, p.z)};
        slot.retry = performance.now() + 450;
      }
      const floor = slot.probe.floor;
      // A carried, tipped or unsupported item must not cast a floating floor decal.
      if (floor == null || Math.abs(floor - loungeOrigin.y) > .07
        || bottom - floor > .12 || floor - bottom > .035) { slot.index = -1; continue; }
      const angle = Math.PI * .25 + (q ? 2 * Math.atan2(q.y, q.w) : 0);
      if (slot.index !== count || slot.x !== p.x || slot.z !== p.z
        || slot.angle !== angle || slot.floor !== floor) {
        if (slot.index !== count) {
          const missing = [-4, -4];
          const [a = missing, b = missing, c = missing, d = missing] = footprint.contacts;
          contactsA.setXYZW(count, ...a, ...b);
          contactsB.setXYZW(count, ...c, ...d);
          contactScale.setXY(count, footprint.width * 1.06 / .13, footprint.depth * 1.08 / .13);
          contactsA.needsUpdate = contactsB.needsUpdate = contactScale.needsUpdate = true;
        }
        extent.set(footprint.width * 1.06, 1, footprint.depth * 1.08);
        transform.makeRotationY(angle).scale(extent).setPosition(p.x, floor + .0035, p.z);
        shade.setMatrixAt(count, transform);
        Object.assign(slot, {index: count, x: p.x, z: p.z, angle, floor});
        changed = true;
      }
      count++;
    }
    if (changed) shade.instanceMatrix.needsUpdate = true;
    const resized = shade.count !== count;
    shade.count = count;
    return changed || resized;
  }
  return {update, dispose() { scene.remove(shade); shade.dispose(); geometry.dispose(); material.dispose(); }};
}
