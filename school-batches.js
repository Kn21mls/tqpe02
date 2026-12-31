import {Box3, BufferAttribute, BufferGeometry, Frustum, InterleavedBuffer, InterleavedBufferAttribute, Matrix4, Mesh, Object3D} from 'three';
import {boxOutsideFrustum} from './map-instance-culling.js';

// The school comes in pieces, one surface of one room each, so that what is out
// of sight can be left out. Drawn one by one the pieces would cost a call each.
// Here all pieces of a surface share one buffer, and a single call draws those
// in view, the nearest first. The surfaces take turns the same way: what stands
// behind something already drawn costs the graphics card next to nothing.
//
// The pieces themselves stay in the scene untouched: rays, collisions and every
// rule that hides a mesh work with them. Only the picture is made from the
// batch. A piece that has changed since, like a table that gave away a chair or
// a row of lockers with one of them open, is drawn on its own as long as it has.
const plain = Object3D.prototype;
const shown = new WeakMap(), gates = new WeakMap();         // the models of a scene; what a renderer is drawing now
function same({elements: a}, {elements: b}) {
  for (let i = 0; i < 16; i++) if (a[i] !== b[i]) return false;
  return true;
}

// Small normals come four bytes apart, so the loader calls them interleaved.
const rowOf = attribute => attribute.isInterleavedBufferAttribute ? attribute.data.stride : attribute.itemSize;
const valuesOf = attribute => attribute.isInterleavedBufferAttribute ? attribute.data.array : attribute.array;
function keep(attribute, array) { (attribute.isInterleavedBufferAttribute ? attribute.data : attribute).array = array; }
const alone = attribute => !attribute.isInterleavedBufferAttribute || !attribute.offset && attribute.data.count === attribute.count;

function layout({attributes}) {
  return Object.entries(attributes).map(([name, attribute]) => [name, valuesOf(attribute).constructor.name, attribute.itemSize, rowOf(attribute), attribute.normalized].join(':'))
    .sort().join();
}

function fits(mesh, doors) {
  const {geometry, material} = mesh;
  return mesh.isMesh && !mesh.isInstancedMesh && !mesh.isSkinnedMesh && !mesh.children.length && !doors?.has(mesh) && mesh.frustumCulled &&
    mesh.onBeforeRender === plain.onBeforeRender && mesh.onAfterRender === plain.onAfterRender &&
    geometry?.index && !Object.keys(geometry.morphAttributes).length &&
    geometry.drawRange.start === 0 && geometry.drawRange.count >= geometry.index.count &&
    Object.values(geometry.attributes).every(alone) &&
    material && !Array.isArray(material) && !material.transparent && material.depthWrite && !material.transmission;
}

function join(pieces) {
  const geometry = new BufferGeometry(), first = pieces[0].geometry;
  for (const [name, model] of Object.entries(first.attributes)) {
    const row = rowOf(model), joined = new (valuesOf(model).constructor)(pieces.reduce((sum, piece) => sum + piece.geometry.attributes[name].count, 0) * row);
    let at = 0;
    for (const piece of pieces) {
      const own = piece.geometry.attributes[name], share = joined.subarray(at, at += own.count * row);
      share.set(valuesOf(own).subarray(0, share.length));
      keep(own, share);                                    // the numbers of a piece now lie in the buffer of its batch
    }
    geometry.setAttribute(name, model.isInterleavedBufferAttribute
      ? new InterleavedBufferAttribute(new InterleavedBuffer(joined, row), model.itemSize, 0, model.normalized) : new BufferAttribute(joined, model.itemSize, model.normalized));
  }
  const vertices = geometry.attributes.position.count;
  const index = new (vertices > 65535 ? Uint32Array : Uint16Array)(pieces.reduce((sum, piece) => sum + piece.count, 0));
  let from = 0, base = 0;
  for (const piece of pieces) {
    const own = piece.geometry.index.array;
    for (let i = 0; i < piece.count; i++) index[from + i] = own[i] + base;
    piece.start = from;
    from += piece.count;
    base += piece.geometry.attributes.position.count;
  }
  geometry.setIndex(new BufferAttribute(index, 1));
  return geometry;
}

// The renderer knows one range per mesh. While a batch is being drawn, its call
// goes out with all ranges in view instead.
function gate(renderer) {
  const gl = renderer.getContext();
  if (gates.has(gl)) return gates.get(gl);
  const door = {entry: null, multi: null}, draw = gl.drawElements;
  // What the card lent before a reset no longer works after it.
  const borrow = () => { door.multi = gl.getExtension('WEBGL_multi_draw'); };
  borrow();
  gl.canvas?.addEventListener('webglcontextrestored', borrow);
  gl.drawElements = function(mode, count, type, offset) {
    const {entry, multi} = door;
    if (!entry || entry.draws < 2) draw.call(gl, mode, count, type, offset);
    else if (multi) multi.multiDrawElementsWEBGL(mode, entry.counts, 0, type, entry.starts, 0, entry.draws);
    else for (let i = 0; i < entry.draws; i++) draw.call(gl, mode, entry.counts[i], type, entry.starts[i]);
  };
  gates.set(gl, door);
  return door;
}

export function createSchoolBatches(meshes, doors) {
  const groups = new Map();
  for (const mesh of meshes) {
    if (!fits(mesh, doors)) continue;
    const {geometry, material} = mesh;
    geometry.boundingBox ?? geometry.computeBoundingBox();
    const box = new Box3().copy(geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
    if (box.isEmpty() || !Number.isFinite(box.min.lengthSq() + box.max.lengthSq())) continue;
    const key = [material.uuid, mesh.renderOrder, mesh.layers.mask, layout(geometry), mesh.matrixWorld.elements.join()].join();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({mesh, geometry, material, box, index: geometry.index, position: geometry.attributes.position, count: geometry.index.count, start: 0, away: 0});
  }
  const batches = [], owners = new Map(), joint = new Set();
  for (const pieces of groups.values()) {
    if (pieces.length < 2) continue;                       // nothing to gain
    const {mesh, material} = pieces[0], batch = new Mesh(join(pieces), material);
    batch.name = 'batch';
    batch.matrixAutoUpdate = batch.matrixWorldAutoUpdate = false;
    batch.matrix.copy(mesh.matrixWorld);
    batch.matrixWorld.copy(mesh.matrixWorld);
    batch.renderOrder = mesh.renderOrder;
    batch.layers.mask = mesh.layers.mask;
    batch.frustumCulled = false;                           // every piece is tested by itself
    batch.visible = false;
    const entry = {batch, pieces, order: mesh.renderOrder, near: 0, bytes: batch.geometry.index.array.BYTES_PER_ELEMENT, matrix: mesh.matrixWorld.clone(),
      starts: new Int32Array(pieces.length), counts: new Int32Array(pieces.length), draws: 0};
    batch.onBeforeRender = renderer => { gate(renderer).entry = entry; };
    batch.onAfterRender = renderer => { gate(renderer).entry = null; };
    batches.push(entry);
    for (const attribute of Object.values(batch.geometry.attributes)) joint.add(valuesOf(attribute).buffer);
    for (const piece of pieces) owners.set(piece.mesh, batch);
  }
  // The file came as a few large buffers that every mesh reads from. The batches
  // have taken nearly all of it along: the others keep only their own part, and
  // the browser gets the rest back.
  if (batches.length) for (const {geometry} of meshes) for (const attribute of Object.values(geometry?.attributes ?? {})) {
    const values = valuesOf(attribute);
    if (!joint.has(values.buffer) && values.byteLength < values.buffer.byteLength / 2) keep(attribute, values.slice());
  }

  const frustum = new Frustum(), clip = new Matrix4(), hidden = [], view = [], front = [];
  const nearer = (a, b) => a.away - b.away, before = (a, b) => a.near - b.near;
  let busy = false;
  const stats = {batches: batches.length, pieces: owners.size, drawn: 0, calls: 0};
  function begin(camera) {
    end();
    busy = true;
    stats.drawn = stats.calls = 0;
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const {12: x, 13: y, 14: z} = camera.matrixWorld.elements;
    front.length = 0;
    for (const entry of batches) {
      const {batch, pieces, starts, counts, bytes} = entry;
      view.length = 0;
      for (const piece of pieces) {
        const {mesh, box} = piece;
        // A piece that has changed is drawn by itself until it is as before.
        if (!mesh.visible || !mesh.parent || mesh.geometry !== piece.geometry || mesh.material !== piece.material || mesh.children.length ||
            piece.geometry.index !== piece.index || piece.geometry.attributes.position !== piece.position || !same(mesh.matrixWorld, entry.matrix)) continue;
        mesh.visible = false;
        hidden.push(mesh);
        if (boxOutsideFrustum(box, frustum.planes)) continue;
        const dx = Math.max(box.min.x - x, 0, x - box.max.x), dy = Math.max(box.min.y - y, 0, y - box.max.y), dz = Math.max(box.min.z - z, 0, z - box.max.z);
        piece.away = dx * dx + dy * dy + dz * dz;
        view.push(piece);
      }
      batch.visible = view.length > 0;
      if (!view.length) continue;
      view.sort(nearer);
      entry.near = view[0].away;
      front.push(entry);
      let draws = 0, total = 0;
      for (const {start, count} of view) {
        total += count;
        if (draws && starts[draws - 1] + counts[draws - 1] * bytes === start * bytes) { counts[draws - 1] += count; continue; }
        starts[draws] = start * bytes;
        counts[draws++] = count;
      }
      entry.draws = draws;
      batch.geometry.setDrawRange(draws > 1 ? 0 : starts[0] / bytes, total);
      stats.drawn += view.length;
      stats.calls++;
    }
    front.sort(before).forEach(({batch, order}, i) => { batch.renderOrder = order - 1 + i / front.length; });
  }
  function end() {
    if (!busy) return;
    busy = false;
    for (const mesh of hidden) mesh.visible = true;
    hidden.length = 0;
    for (const {batch} of batches) batch.visible = false;
  }

  return {
    stats,
    meshes: batches.map(({batch}) => batch),
    // The mesh that is drawn for this piece of the school.
    drawnBy: mesh => owners.get(mesh) ?? mesh,
    begin, end,
    // Every picture of the scene, whatever camera takes it.
    attach(scene, model) {
      if (batches.length) model.add(...batches.map(({batch}) => batch));
      const own = {begin, end, model};
      let list = shown.get(scene);
      if (!list) {
        shown.set(scene, list = new Set());
        const {onBeforeRender, onAfterRender} = scene;
        scene.onBeforeRender = (renderer, from, camera, target) => {
          onBeforeRender.call(scene, renderer, from, camera, target);
          for (const item of list) if (scene.children.includes(item.model)) item.begin(camera);
        };
        scene.onAfterRender = (...args) => { for (const item of list) item.end(); onAfterRender.apply(scene, args); };
      }
      list.add(own);
      return () => {
        end();
        list.delete(own);
        for (const {batch} of batches) { batch.removeFromParent(); batch.geometry.dispose(); }
      };
    },
  };
}
