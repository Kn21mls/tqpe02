import {BufferAttribute, BufferGeometry, CanvasTexture, Mesh, MeshBasicMaterial, RepeatWrapping, SRGBColorSpace, Vector3} from 'three';
import {wallCorners, wallQuads} from './hunt-arena.js';

// The parts of the school that are not open yet sit behind plasterboard partitions: one box per
// grid step that leaves the open zone (baked into dist/school-arena.json). Sheets are 1.2 m wide.
const sheet = 1.2;

function plasterboard() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.fillStyle = '#d8d3c6';
  context.fillRect(0, 0, 256, 256);
  // A little grain, then the sheet joints on two edges.
  for (let i = 0; i < 1800; i++) {
    context.fillStyle = Math.random() < .5 ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.05)';
    context.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  context.fillStyle = '#b8b1a1';
  context.fillRect(0, 0, 3, 256);
  context.fillRect(0, 0, 256, 2);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export function createArenaWalls(walls, tile) {
  const positions = [], uvs = [], indices = [];
  const along = new Vector3(), across = new Vector3();
  for (const wall of walls) {
    const corners = wallCorners(wall, tile);
    along.set(Math.cos(wall.yaw), 0, -Math.sin(wall.yaw));
    across.set(Math.sin(wall.yaw), 0, Math.cos(wall.yaw));
    for (const {corners: quad, axis} of wallQuads) {
      const base = positions.length / 3;
      for (const index of quad) {
        const point = corners[index];
        positions.push(point.x, point.y, point.z);
        uvs.push(point.dot(axis === 'along' ? along : across) / sheet, point.y / sheet);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  const map = plasterboard();
  const mesh = new Mesh(geometry, new MeshBasicMaterial(map ? {map} : {color: 0xd8d3c6}));
  mesh.name = 'arena-walls';
  return mesh;
}
