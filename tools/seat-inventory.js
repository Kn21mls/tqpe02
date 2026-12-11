const families = {
  chair: {pose: 'sit-chair', material: /(?:^|_)chair(?:_|$)/i},
  bench: {pose: 'sit-bench', material: /(?:^|_)bench(?:_|$)/i},
  sofa: {pose: 'sit-sofa', material: /(?:^|_)(?:sofa(?:_|$)|leather_(?:black2?|red|green|brown)(?:_|$))/i},
};
const allowedPoses = new Set(Object.values(families).map(family => family.pose));
const seatStart = value => typeof value === 'string' && /^seat(?:\.|$)/i.test(value);
const seatId = /^seat\.[a-z0-9_-]+(?:\.[a-z0-9_-]+)+$/;

function activeNodes(gltf, nodes) {
  const visited = new Set();
  const pending = [...(gltf.scenes?.[gltf.scene ?? 0]?.nodes ?? [])];
  while (pending.length) {
    const index = pending.pop();
    if (visited.has(index) || !nodes[index]) continue;
    visited.add(index);
    pending.push(...(nodes[index].children ?? []));
  }
  return visited;
}

// Audit authored metadata only. Do not derive transforms or seat IDs from loose furniture:
// a valid declaration still needs real in-game pose/clearance and occupancy verification.
export function validateSeatAnchors(gltf) {
  const nodes = gltf.nodes ?? [];
  const active = activeNodes(gltf, nodes);
  const candidates = [];
  const counts = new Map();
  for (const [nodeIndex, {name, extras, mesh, skin, camera}] of nodes.entries()) {
    const authored = extras?.nis_id;
    const pose = extras?.nis_pose;
    if (!seatStart(name) && !seatStart(authored) && !Object.hasOwn(extras ?? {}, 'nis_pose')) continue;
    const id = authored ?? name ?? null;
    const issues = [];
    if (!seatId.test(typeof id === 'string' ? id : '')) issues.push('invalid-id');
    if (seatStart(name) && authored != null && name !== authored) issues.push('conflicting-id');
    if (!allowedPoses.has(pose)) issues.push('invalid-pose');
    if (mesh != null || skin != null || camera != null) issues.push('not-an-anchor-node');
    if (!active.has(nodeIndex)) issues.push('not-in-default-scene');
    if (typeof id === 'string') counts.set(id, (counts.get(id) ?? 0) + 1);
    candidates.push({id, pose: pose ?? null, nodeIndex, issues});
  }
  for (const {id, issues} of candidates) {
    if (counts.get(id) > 1) issues.push('duplicate-id');
  }
  return {
    valid: candidates.filter(anchor => !anchor.issues.length),
    invalid: candidates.filter(anchor => anchor.issues.length),
  };
}

export function inventorySeats(gltf, meshes, {entries, pieceStats}) {
  const anchors = validateSeatAnchors(gltf);
  const materials = new Set(meshes.flatMap(mesh => (Array.isArray(mesh.material)
    ? mesh.material : [mesh.material]).map(material => material?.name).filter(Boolean)));
  const furniture = Object.fromEntries(Object.entries(families).map(([family, {pose, material}]) => {
    const detectedMaterials = [...materials].filter(name => material.test(name)).sort();
    const wholeProps = entries.filter(entry => entry.family === family);
    const wholePropIds = wholeProps.map(entry => entry.id).sort();
    const wholeMaterials = new Set(wholeProps.map(entry => entry.name));
    const unclassifiedMaterials = detectedMaterials.filter(name => !wholeMaterials.has(name));
    const authoredIds = anchors.valid.filter(anchor => anchor.pose === pose).map(anchor => anchor.id).sort();
    const evidence = wholePropIds.length ? 'whole-candidates' : detectedMaterials.length ? 'unclassified-geometry' : 'not-detected';
    return [family, {evidence, wholePropIds, detectedMaterials, unclassifiedMaterials, authoredIds}];
  }));
  return {anchors, furniture, scannerStats: pieceStats};
}
