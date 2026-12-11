import {Box3, Vector3} from 'three';

export const maxChalkStrokes = 256;
export const maxChalkPoints = 96;
const storageKey = 'nis-chalk-drawings-v1';
const maxStoredChars = 1_000_000;
export const isChalkBoard = object => Boolean(object?.isMesh && /chalkboard|whiteboard/.test(object.material?.name ?? ''));

export function indexChalkBoards(meshes) {
  const boards = new Map(), duplicate = new Set(), signatureOf = new Map();
  for (const mesh of new Set(meshes)) {
    if (!isChalkBoard(mesh) || !mesh.geometry.attributes.position) continue;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const bounds = new Box3().copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
    if (bounds.isEmpty()) continue;
    const values = [...bounds.min, ...bounds.max];
    if (values.some(value => !Number.isFinite(value))) continue;
    const id = JSON.stringify([mesh.name, mesh.material.name, mesh.geometry.attributes.position.count,
      mesh.geometry.index?.count ?? null, ...values.map(value => Math.round(value * 10000))]);
    if (duplicate.has(id)) continue;
    if (boards.has(id)) {
      signatureOf.delete(boards.get(id).mesh);
      boards.delete(id);
      duplicate.add(id);
      continue;
    }
    boards.set(id, {mesh, bounds: bounds.expandByScalar(.03)});
    signatureOf.set(mesh, id);
  }
  return {boards, signatureOf};
}

export function createChalkStorage(mapVersion, boards, getStorage) {
  if (typeof mapVersion !== 'string' || !/^[a-f0-9]{64}$/.test(mapVersion)) return null;
  const point = new Vector3();
  return {
    load() {
      try {
        const raw = getStorage()?.getItem(storageKey);
        if (typeof raw !== 'string' || raw.length > maxStoredChars) return [];
        const data = JSON.parse(raw);
        if (data?.version !== 1 || data.mapVersion !== mapVersion || !Array.isArray(data.strokes)) return [];
        const restored = [];
        for (const item of data.strokes.slice(-maxChalkStrokes)) {
          if (typeof item?.board !== 'string') continue;
          const board = boards.get(item.board);
          if (!board || !Array.isArray(item.points) || !item.points.length || item.points.length > maxChalkPoints ||
              !item.points.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite) &&
                board.bounds.containsPoint(point.fromArray(p)))) continue;
          restored.push({board: board.mesh, points: item.points});
        }
        return restored;
      } catch { return []; }
    },
    save(strokes, signatureOf) {
      try {
        const serialized = [];
        for (const s of strokes.slice(-maxChalkStrokes)) {
          const board = signatureOf.get(s.board);
          if (!board) continue;
          serialized.push({board, points: s.points.map(p => [p.x, p.y, p.z].map(v => Number(v.toFixed(4))))});
        }
        const raw = JSON.stringify({version: 1, mapVersion, strokes: serialized});
        if (raw.length <= maxStoredChars) getStorage()?.setItem(storageKey, raw);
      } catch { /* Disabled or full local storage must never interrupt drawing. */ }
    },
  };
}
