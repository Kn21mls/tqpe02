// Decides which mesh parts move together as one piece of furniture.
//
// The map exports one object as several connected components, and a chair's legs or a desk's
// frame live in other materials. A part joins a piece when their boxes touch (within `grow`),
// hardware (legs, frames) joins the one piece it touches, and anything doubtful stays static,
// so furniture is never torn apart. Pure data in, pure data out: no three.js objects needed
// beyond Box3-like {min, max}.

function overlap(a, b, grow) {
  return a.min.x - grow <= b.max.x && a.max.x + grow >= b.min.x &&
    a.min.y - grow <= b.max.y && a.max.y + grow >= b.min.y &&
    a.min.z - grow <= b.max.z && a.max.z + grow >= b.min.z;
}

function volumeOfOverlap(a, b) {
  const x = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x);
  const y = Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y);
  const z = Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z);
  return Math.max(0, x) * Math.max(0, y) * Math.max(0, z) + 1e-9;
}

function union(into, box) {
  into.min.x = Math.min(into.min.x, box.min.x); into.min.y = Math.min(into.min.y, box.min.y); into.min.z = Math.min(into.min.z, box.min.z);
  into.max.x = Math.max(into.max.x, box.max.x); into.max.y = Math.max(into.max.y, box.max.y); into.max.z = Math.max(into.max.z, box.max.z);
}

const sizeOf = box => ({x: box.max.x - box.min.x, y: box.max.y - box.min.y, z: box.max.z - box.min.z});

// parts: [{id, kind: 'prop' | 'hardware', family, box: {min, max}, exclusive?}]. Parts of one piece share a
// family (the prop's material profile). limits(family) -> {min, max} for the whole piece.
// Returns {pieces: [{parts: [...ids], hardware: [...ids], box}], rejected: [{ids, reason}]}.
export function groupPieces(parts, {grow = .02, hardwareGrow = .008, limits, hardwareReach = 2} = {}) {
  const byId = new Map(parts.map(part => [part.id, part]));
  const props = parts.filter(part => part.kind === 'prop');
  const hardware = parts.filter(part => part.kind === 'hardware');
  const root = new Map(props.map(part => [part.id, part.id]));
  const find = id => { while (root.get(id) !== id) { root.set(id, root.get(root.get(id))); id = root.get(id); } return id; };
  // Sweep along x: only parts whose x ranges meet can touch.
  const order = [...props].sort((a, b) => a.box.min.x - b.box.min.x);
  for (let i = 0; i < order.length; i++) {
    for (let j = i + 1; j < order.length && order[j].box.min.x <= order[i].box.max.x + grow; j++) {
      if (order[i].family === order[j].family && overlap(order[i].box, order[j].box, grow)) {
        root.set(find(order[i].id), find(order[j].id));
      }
    }
  }
  const groups = new Map();
  for (const part of props) {
    const key = find(part.id);
    if (!groups.has(key)) groups.set(key, {parts: [], hardware: [], family: part.family, box: {min: {...part.box.min}, max: {...part.box.max}}, shared: false, boxes: []});
    const group = groups.get(key);
    group.parts.push(part.id);
    group.boxes.push(part.box);
    union(group.box, part.box);
  }
  let pieces = [...groups.values()];
  // A frame part belongs to the nearest whole object it holds up. If two objects of one kind
  // are equally near (a seat and its base share the legs) they join into one piece; if objects
  // of different kinds are equally near, a toss-up, both stay static.
  const link = pieces.map((_, i) => i);
  const top = i => { while (link[i] !== i) { link[i] = link[link[i]]; i = link[i]; } return i; };
  const claims = [];
  const centreOf = box => ({x: (box.min.x + box.max.x) / 2, z: (box.min.z + box.max.z) / 2});
  for (const part of hardware) {
    const size = sizeOf(part.box);
    if (Math.max(size.x, size.y, size.z) > hardwareReach) continue;   // rails, shelving: not a leg
    const here = centreOf(part.box);
    const hits = [];
    // A leg belongs to what it holds up: its top ends inside the piece's own height.
    pieces.forEach((piece, i) => {
      if (!overlap(piece.box, part.box, hardwareGrow) || part.box.max.y > piece.box.max.y + .03 || part.box.max.y < piece.box.min.y - .03) return;
      let nearest = Infinity;
      for (const box of piece.boxes) {
        const c = centreOf(box);
        nearest = Math.min(nearest, Math.hypot(c.x - here.x, c.z - here.z));
      }
      hits.push({i, distance: nearest});
    });
    if (!hits.length) continue;
    if (part.exclusive && hits.length > 1) {
      for (const hit of hits) pieces[hit.i].shared = true;
      continue;
    }
    hits.sort((a, b) => a.distance - b.distance);
    const best = hits[0];
    const close = hits.filter(hit => hit.distance <= best.distance * 1.6 + .02);
    claims.push({id: part.id, best: best.i});
    for (const hit of close.slice(1)) {
      if (pieces[hit.i].family === pieces[best.i].family) link[top(hit.i)] = top(best.i);
      else { pieces[hit.i].shared = true; pieces[best.i].shared = true; }
    }
  }
  const merged = new Map();
  pieces.forEach((piece, i) => {
    const key = top(i);
    if (!merged.has(key)) merged.set(key, {parts: [], hardware: [], family: piece.family, box: {min: {...piece.box.min}, max: {...piece.box.max}}, shared: false});
    const target = merged.get(key);
    target.parts.push(...piece.parts);
    union(target.box, piece.box);
    target.shared ||= piece.shared;
  });
  for (const {id, best} of claims) merged.get(top(best)).hardware.push(id);
  pieces = [...merged.values()];
  const accepted = [], rejected = [];
  for (const piece of pieces) {
    const boxed = {min: {...piece.box.min}, max: {...piece.box.max}};
    for (const id of piece.hardware) union(boxed, byId.get(id).box);
    piece.box = boxed;
    const size = sizeOf(boxed);
    const {min, max, minHeight = 0, minFootprint = 0, maxSpan = Infinity} = limits(piece.family);
    const footprint = Math.min(size.x, size.z), span = Math.max(size.x, size.z);
    if (piece.shared) rejected.push({ids: piece.parts, hardware: piece.hardware, reason: 'shared'});
    else if (Math.max(size.x, size.y, size.z) > max) rejected.push({ids: piece.parts, hardware: piece.hardware, reason: 'large'});
    else if (Math.min(size.x, size.y, size.z) < min) rejected.push({ids: piece.parts, hardware: piece.hardware, reason: 'small'});
    else if (size.y < minHeight || footprint < minFootprint || span > maxSpan) {
      rejected.push({ids: piece.parts, hardware: piece.hardware, reason: 'incomplete'});
    } else accepted.push(piece);
  }
  return {pieces: accepted, rejected};
}
