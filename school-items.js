import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, FrontSide,
  IcosahedronGeometry, LatheGeometry, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry, Vector2,
} from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// Metres, kilograms, and Rapier damping. These are the eight objects available in Free Play.
export const schoolItems = {
  flashlight: {ru: 'Фонарик', en: 'Flashlight', size: [.064, .064, .2], mass: .21, drag: .3, bounce: 0, throwable: false},
  plane: {sound: 'paper', ru: 'Бумажный самолётик', en: 'Paper plane', size: [.28, .045, .32], mass: .005, drag: .38, bounce: .05, speed: 7.8, tone: [530, 1700]},
  apple: {sound: 'thump', ru: 'Откусанное яблоко', en: 'Bitten apple', size: [.082, .076, .082], mass: .125, drag: .22, bounce: .24, speed: 8.6, tone: [158, 980]},
  paper: {sound: 'paper', ru: 'Скомканная бумага', en: 'Paper ball', size: [.073, .071, .075], mass: .013, drag: 1.45, bounce: .16, speed: 5.8, tone: [390, 2100]},
  pencil: {sound: 'tap', ru: 'Карандаш', en: 'Pencil', size: [.009, .177, .009], mass: .007, drag: .58, bounce: .30, speed: 7.1, tone: [790, 2900]},
  bottle: {sound: 'tin', ru: 'Пустая бутылка', en: 'Empty bottle', size: [.067, .211, .067], mass: .024, drag: .92, bounce: .37, speed: 6.8, tone: [290, 1750]},
  tennis: {ru: 'Теннисный мяч', en: 'Tennis ball', size: [.067, .067, .067], mass: .058, drag: .31, bounce: .79, speed: 10.1, tone: [230, 1240]},
  chalk: {sound: 'tap', ru: 'Мел', en: 'Chalk', size: [.012, .063, .012], mass: .011, drag: .43, bounce: .29, speed: 6.7, tone: [680, 2300]},
};

export function paperPlaneGeometry() {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([
    0, 0, -.18, -.14, .01, .13, 0, -.04, .09,
    0, 0, -.18, 0, -.04, .09, .14, .01, .13,
    0, -.04, .09, 0, .002, -.18, 0, .012, .068,
  ], 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function createItemMesh(id) {
  const parts = [];
  const paint = (geometry, color) => {
    const colors = [], shade = new Color(color);
    const {position} = geometry.attributes;
    for (let i = 0; i < position.count; i++) colors.push(shade.r, shade.g, shade.b);
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    parts.push(geometry);
    return geometry;
  };
  const tube = (top, bottom, height, sides, y, color) => paint(new CylinderGeometry(top, bottom, height, sides).translate(0, y, 0), color);
  const box = (x, y, z, offset, color) => paint(new BoxGeometry(x, y, z).translate(offset, 0, 0), color);
  if (id === 'chaos-crate:blue' || id === 'chaos-crate:red') {
    const straps = id.endsWith('blue') ? 0x4b87bd : 0xad4b4b;
    box(.37, .28, .30, 0, 0x72756b);
    box(.036, .29, .31, -.115, straps);
    box(.036, .29, .31, .115, straps);
    box(.14, .035, .022, 0, 0x252923);
  }
  if (id === 'plane') paint(paperPlaneGeometry(), 0xe6dfcd);
  if (id === 'apple') {
    const fruit = paint(new SphereGeometry(1, 18, 12), 0xa9362d);
    const {position, color} = fruit.attributes;
    const flesh = new Color(0xf3dcab);
    for (let i = 0; i < position.count; i++) {
      let x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      if (x > .66 && y > -.18 && y < .82 && Math.abs(z) < .64) {
        x = .54 + .045 * Math.cos(z * 16 + y * 12);
        color.setXYZ(i, flesh.r, flesh.g, flesh.b);
      }
      position.setXYZ(i, x * .041, y * .035, z * .041);
    }
    fruit.computeVertexNormals();
    tube(.002, .003, .017, 5, .038, 0x503925).rotateZ(-.22);
  }
  if (id === 'paper') {
    const paper = paint(new IcosahedronGeometry(.039, 1), 0xded8c4);
    const {position, color} = paper.attributes;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      const fold = .91 + .15 * Math.sin(x * 152 + y * 188 + z * 213);
      position.setXYZ(i, x * fold, y * fold * .88, z * fold);
      color.setXYZ(i, color.getX(i) * fold, color.getY(i) * fold, color.getZ(i) * fold);
    }
    paper.computeVertexNormals();
  }
  if (id === 'flashlight') {
    tube(.021, .021, .138, 12, -.029, 0x272e30).rotateX(-Math.PI / 2);
    tube(.031, .021, .034, 12, .057, 0x3a4346).rotateX(-Math.PI / 2);
    tube(.032, .032, .019, 12, .081, 0x222729).rotateX(-Math.PI / 2);
    tube(.026, .026, .003, 12, .091, 0xd2ccb7).rotateX(-Math.PI / 2);
    tube(.009, .009, .006, 10, .022, 0x566657).translate(0, 0, -.045);
  }
  if (id === 'pencil') {
    tube(.0043, .0043, .146, 6, -.006, 0xdb9e39);
    tube(.0011, .0043, .014, 6, .074, 0xccaa78);
    tube(0, .00115, .006, 6, .084, 0x343335);
    tube(.0044, .0044, .006, 6, -.077, 0xbbb3a0);
    tube(.0039, .0041, .006, 6, -.083, 0xb76872);
  }
  if (id === 'bottle') {
    paint(new LatheGeometry([
      [0,-.107],[.024,-.107],[.032,-.094],[.031,-.075],[.033,-.07],[.031,-.063],
      [.033,-.057],[.031,-.045],[.032,.043],[.029,.055],[.014,.078],[.011,.083],[.011,.095],
    ].map(point => new Vector2(...point)), 12), 0x9bb7af);
    tube(.013, .013, .014, 12, .097, 0x386984);
    tube(.0324, .0324, .029, 12, -.008, 0x748f88);
  }
  if (id === 'tennis') {
    paint(new SphereGeometry(.0335, 16, 12), 0xaaa54a);
    paint(new TorusGeometry(.032, .0015, 4, 22).rotateX(.8), 0xf1ead9);
  }
  if (id === 'chalk') {
    tube(.0051, .0059, .058, 8, 0, 0xe4ddca);
    tube(.0047, .0051, .003, 8, .03, 0xf1e7d7).rotateZ(.1);
  }
  if (!parts.length) throw new Error('Unknown school item: ' + id);
  const geometries = parts.map(part => {
    part.deleteAttribute('uv');
    return part.index ? part.toNonIndexed() : part;
  });
  const geometry = mergeGeometries(geometries);
  geometries.forEach(part => part.dispose());
  parts.filter(part => part.index).forEach(part => part.dispose());
  return new Mesh(geometry, new MeshStandardMaterial({
    vertexColors: true, roughness: id === 'bottle' ? .34 : .82, side: id === 'plane' ? DoubleSide : FrontSide,
  }));
}
