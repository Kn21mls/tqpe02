import {BoxGeometry, Group, Mesh, MeshBasicMaterial} from 'three';

const colours = [0xe2bd4e, 0xace500, 0x83d8ff];

export function createHuntPanels(scene, nodes) {
  const root = new Group();
  const panelGeometry = new BoxGeometry(.42, .42, .22);
  const standGeometry = new BoxGeometry(.08, .72, .08);
  const standMaterial = new MeshBasicMaterial({color: 0x292d31});
  const used = new MeshBasicMaterial({color: 0x404843});
  const wallGeometry = new BoxGeometry(.42, .42, .16);
  const stations = nodes.map(({position, mounted, yaw}, index) => {
    const material = new MeshBasicMaterial({color: colours[index]});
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
    return {box, material};
  });
  scene.add(root);
  return {
    stations,
    update(done) {
      for (const [index, {box, material}] of stations.entries()) box.material = done.includes(index) ? used : material;
    },
    dispose() {
      scene.remove(root);
      panelGeometry.dispose();
      wallGeometry.dispose();
      standGeometry.dispose();
      for (const {material} of stations) material.dispose();
      standMaterial.dispose();
      used.dispose();
    },
  };
}
