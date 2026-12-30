// The grid of the air inside the school, the coarser one around it, and the ray
// trees of cull-map.mjs.
import {BufferAttribute, BufferGeometry} from 'three';
import {MeshBVH, SAH} from 'three-mesh-bvh';

const grid = (cell, low, size) => {
  const [X, Y, Z] = size, steps = [1, -1, X, -X, X * Y, -X * Y];
  const at = (x, y, z) => x + X * (y + Y * z), cellOf = (value, axis) => Math.floor((value - low[axis]) / cell);
  return {
    cell, low, size, cells: X * Y * Z, steps, at, cellOf,
    inside: (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < X && y < Y && z < Z,
    onEdge: index => { const x = index % X, y = Math.floor(index / X) % Y, z = Math.floor(index / X / Y); return !x || !y || !z || x === X - 1 || y === Y - 1 || z === Z - 1; },
    placeOf: index => [(index % X + .5) * cell + low[0], (Math.floor(index / X) % Y + .5) * cell + low[1], (Math.floor(index / X / Y) + .5) * cell + low[2]],
    cellAt: ([x, y, z]) => at(cellOf(x, 0), cellOf(y, 1), cellOf(z, 2)),
  };
};
export const rooms = grid(.25, [-8, -1, -8], [640, 60, 460]);           // metres; cells along x, y, z
export const yard = grid(1, [-60, -1, -60], [270, 27, 230]);
export const head = .18;                                                // the eye stays this far from a wall
export const {cell, low, size, cells, at, cellOf, inside, placeOf} = rooms;

// A small steady generator: the same school gives the same file on every computer.
export function dice(seed) {
  let state = seed >>> 0 || 1;
  return () => { state ^= state << 13; state >>>= 0; state ^= state >>> 17; state ^= state << 5; state >>>= 0; return state / 2 ** 32; };
}

export function treeOf(positions) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(new BufferAttribute(Uint32Array.from({length: positions.length / 3}, (_, i) => i), 1));
  // Streets reach half a kilometre away, the school is a hundred metres: only SAH keeps the tree quick.
  return new MeshBVH(geometry, {maxLeafTris: 8, strategy: SAH, maxDepth: 60});
}
