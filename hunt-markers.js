import {CanvasTexture, Group, Sprite, SpriteMaterial, SRGBColorSpace} from 'three';

// Markers drawn through walls for a few seconds: the Hall Monitor lit up from the cameras (D-003),
// footsteps the monitor heard, and sparking panels. One pooled sprite per kind and slot.
const kinds = {
  monitor: {colour: '#ff3b3b', size: .55},
  heard: {colour: '#ffb03b', size: .4},
  spark: {colour: '#fff25c', size: .45},
};

function ringTexture(colour) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.strokeStyle = colour;
  context.lineWidth = 7;
  context.beginPath();
  context.arc(32, 32, 24, 0, Math.PI * 2);
  context.stroke();
  context.fillStyle = colour;
  context.beginPath();
  context.arc(32, 32, 7, 0, Math.PI * 2);
  context.fill();
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export function createHuntMarkers(scene) {
  const root = new Group();
  root.renderOrder = 10;
  scene.add(root);
  const materials = {}, pools = {};
  for (const [kind, {colour}] of Object.entries(kinds)) {
    const map = ringTexture(colour);
    materials[kind] = new SpriteMaterial({map, color: map ? 0xffffff : colour, depthTest: false, depthWrite: false, transparent: true});
    pools[kind] = [];
  }
  return {
    // points: [[x, y, z], ...] in world space at floor level.
    show(kind, points = []) {
      const pool = pools[kind];
      while (pool.length < points.length) {
        const sprite = new Sprite(materials[kind]);
        sprite.scale.setScalar(kinds[kind].size);
        sprite.renderOrder = 10;
        root.add(sprite);
        pool.push(sprite);
      }
      let changed = false;
      for (const [index, sprite] of pool.entries()) {
        const point = points[index];
        const visible = Boolean(point);
        if (sprite.visible !== visible) changed = true;
        sprite.visible = visible;
        if (visible) {
          const [x, y, z] = point;
          if (sprite.position.x !== x || sprite.position.z !== z) changed = true;
          sprite.position.set(x, y + 1.35, z);
        }
      }
      return changed;
    },
    clear() {
      let changed = false;
      for (const pool of Object.values(pools)) for (const sprite of pool) {
        changed ||= sprite.visible;
        sprite.visible = false;
      }
      return changed;
    },
    dispose() {
      scene.remove(root);
      for (const material of Object.values(materials)) {
        material.map?.dispose();
        material.dispose();
      }
    },
  };
}
