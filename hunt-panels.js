import {BoxGeometry, CanvasTexture, Group, Mesh, MeshBasicMaterial, SRGBColorSpace} from 'three';

// Up to eight panels. Colours alone are hard to tell apart (yellow and lime with deuteranopia),
// so every cover also carries its number.
export const panelColours = [0xe2bd4e, 0xace500, 0x83d8ff, 0xff8a5c, 0xc58cff, 0x5ce0b0, 0xff6f9a, 0xf2f2f2];

function numberTexture(number, colour, hunt) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const accent = '#' + colour.toString(16).padStart(6, '0');
  context.fillStyle = hunt ? '#373e3d' : accent;
  context.fillRect(0, 0, 128, 128);
  if (hunt) {
    // One printed face, not a luminous block. No extra draw calls or lights.
    context.fillStyle = '#69706a';
    context.fillRect(4, 4, 120, 120);
    context.fillStyle = '#202b2d';
    context.fillRect(6, 6, 116, 116);
    context.fillStyle = '#d3d4bd';
    context.fillRect(14, 13, 100, 83);
    context.fillStyle = accent;
    context.fillRect(14, 101, 48, 13);
    context.fillStyle = '#bdc6b5';
    for (let i = 0; i < 3; ++i) context.fillRect(73 + i*15, 104, 9, 7);
  }
  context.fillStyle = '#141619';
  context.font = 'bold 86px system-ui, sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(String(number), 64, hunt ? 58 : 70);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export function createHuntPanels(scene, nodes, hunt = true) {
  const root = new Group();
  const panelGeometry = new BoxGeometry(.42, .42, .22);
  const standGeometry = new BoxGeometry(.08, .72, .08);
  const standMaterial = new MeshBasicMaterial({color: 0x292d31});
  const used = new MeshBasicMaterial({color: 0x404843});
  const wallGeometry = new BoxGeometry(.42, .42, .16);
  if (hunt) {
    // Free-standing stations need a number on every approach. Use the dark edge
    // otherwise, retaining the exact original dimensions and single material.
    for (const geometry of [panelGeometry, wallGeometry]) {
      const uv = geometry.attributes.uv;
      for (let vertex = geometry === panelGeometry ? 8 : 0; vertex < 16; ++vertex) uv.setXY(vertex, .01, .01);
    }
  }
  const stations = nodes.map(({position, mounted, yaw}, index) => {
    const colour = panelColours[index % panelColours.length];
    const map = numberTexture(index + 1, colour, hunt);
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
