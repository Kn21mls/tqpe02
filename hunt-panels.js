import {BoxGeometry, CanvasTexture, Group, Mesh, MeshBasicMaterial, SRGBColorSpace} from 'three';
import {createCabinets} from './hunt-cabinet.js';

// Up to eight panels. Colours alone are hard to tell apart (yellow and lime with deuteranopia),
// so every cover also carries its number.
export const panelColours = [0xe2bd4e, 0xace500, 0x83d8ff, 0xff8a5c, 0xc58cff, 0x5ce0b0, 0xff6f9a, 0xf2f2f2];

function numberTexture(number, colour) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const accent = '#' + colour.toString(16).padStart(6, '0');
  context.fillStyle = accent;
  context.fillRect(0, 0, 128, 128);
  context.fillStyle = '#141619';
  context.font = 'bold 86px system-ui, sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(String(number), 64, 70);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export function createHuntPanels(scene, nodes, hunt = true) {
  const root = new Group();
  if (hunt) {
    scene.add(root);
    const cabinets = createCabinets(root, nodes, panelColours);
    return {...cabinets, dispose() { scene.remove(root); cabinets.dispose(); }};
  }
  const panelGeometry = new BoxGeometry(.42, .42, .22);
  const standGeometry = new BoxGeometry(.08, .72, .08);
  const standMaterial = new MeshBasicMaterial({color: 0x292d31});
  const used = new MeshBasicMaterial({color: 0x404843});
  const wallGeometry = new BoxGeometry(.42, .42, .16);
  const stations = nodes.map(({position, mounted, yaw}, index) => {
    const colour = panelColours[index % panelColours.length];
    const map = numberTexture(index + 1, colour);
    const material = new MeshBasicMaterial(map ? {map} : {color: colour});
    const box = new Mesh(mounted ? wallGeometry : panelGeometry, material);
    const stand = new Mesh(standGeometry, standMaterial);
    box.position.copy(position).y += .92;
    if (mounted) {
      box.position.copy(position);
      box.rotation.y = yaw;
    } else {
      stand.position.copy(position).y += .35;
      root.add(stand);
    }
    root.add(box);
    return {box, stand: mounted ? null : stand, material, colour};
  });
  scene.add(root);
  return {
    stations,
    update(done) {
      for (const [index, {box, material}] of stations.entries()) box.material = done.includes(index) ? used : material;
    },
    // Rooms use only as many panels as their player count asks for.
    setCount(count) {
      for (const [index, {box, stand}] of stations.entries()) {
        box.visible = index < count;
        if (stand) stand.visible = index < count;
      }
    },
    dispose() {
      scene.remove(root);
      panelGeometry.dispose();
      wallGeometry.dispose();
      standGeometry.dispose();
      for (const {material} of stations) {
        material.map?.dispose();
        material.dispose();
      }
      standMaterial.dispose();
      used.dispose();
    },
  };
}
