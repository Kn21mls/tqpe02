import {BoxGeometry, CanvasTexture, CylinderGeometry, Mesh, MeshStandardMaterial, SRGBColorSpace, TorusGeometry} from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {lightSchoolMaterial} from './school-field.js';

// The Hunt's distribution boards: a painted steel cabinet with a door, hinges, a
// latch, a lamp and conduits into the wall. One draw each, lit like the school.
const sheet = 512, door = {x: 0, y: 0, w: 400, h: 460};
// Plain paints beside the door on the same sheet.
const paints = {body: '#5f6456', edge: '#8a8d7c', dark: '#0d0e0b', steel: '#9a978b', lamp: '#39372f', pipe: '#77756a'};
const cell = name => [456, 40 + Object.keys(paints).indexOf(name) * 80];

function paint(geometry, name, faces = 0) {
  const shape = geometry.index ? geometry.toNonIndexed() : geometry;
  const {position, normal, uv} = shape.attributes, [px, py] = cell(name);
  shape.computeBoundingBox();
  const {min, max} = shape.boundingBox;
  for (let i = 0; i < position.count; i++) {
    const front = normal.getZ(i) * faces > .8 || faces === 2 && Math.abs(normal.getZ(i)) > .8;
    let x = px, y = py;
    if (front) {
      const across = (position.getX(i) - min.x) / (max.x - min.x);
      x = door.x + 2 + (door.w - 4) * (normal.getZ(i) > 0 ? across : 1 - across);
      y = door.y + 2 + (door.h - 4) * (1 - (position.getY(i) - min.y) / (max.y - min.y));
    }
    uv.setXY(i, x / sheet, 1 - y / sheet);
  }
  return shape;
}

const at = (geometry, x, y, z) => geometry.translate(x, y, z);
const pipe = (radius, length) => new CylinderGeometry(radius, radius, length, 10);

function doorParts(side) {
  const turn = geometry => side > 0 ? geometry : geometry.rotateY(Math.PI);
  return [
    turn(at(paint(new RoundedBoxGeometry(.405, .465, .018, 2, .006), 'edge', 1), 0, 0, .061)),
    ...[-.15, .15].map(y => turn(at(paint(pipe(.008, .06), 'steel'), -.207, y, .056))),
    turn(at(paint(pipe(.019, .012).rotateX(Math.PI / 2), 'steel'), .168, -.045, .075)),
    turn(at(paint(new RoundedBoxGeometry(.016, .062, .014, 1, .004), 'steel'), .168, -.06, .086)),
    turn(at(paint(pipe(.017, .014).rotateX(Math.PI / 2), 'steel'), .168, .19, .075)),
    turn(at(paint(new CylinderGeometry(.009, .0125, .016, 12).rotateX(Math.PI / 2), 'lamp'), .168, .19, .086)),
  ];
}

export function cabinetGeometry(mounted) {
  const parts = [...doorParts(1)];
  if (mounted) {
    // Two centimetres off the wall face the box used to float; the back now touches it.
    parts.push(at(paint(new RoundedBoxGeometry(.43, .49, .143, 2, .007), 'body'), 0, 0, -.0265),
      at(paint(new BoxGeometry(.412, .472, .008), 'dark'), 0, 0, .048));
    for (const x of [-.12, -.03]) {
      parts.push(at(paint(pipe(.021, .018), 'steel'), x, .252, -.045), at(paint(pipe(.0125, .1), 'pipe'), x, .3, -.045),
        at(paint(new TorusGeometry(.03, .0125, 8, 6, Math.PI / 2).rotateY(-Math.PI / 2), 'pipe'), x, .35, -.075),
        at(paint(pipe(.0125, .03).rotateX(Math.PI / 2), 'pipe'), x, .38, -.088),
        at(paint(pipe(.026, .006).rotateX(Math.PI / 2), 'steel'), x, .38, -.096));
    }
  } else {
    // A site cabinet on a frame, with a door on both sides: rooms approach it from anywhere.
    parts.push(...doorParts(-1), paint(new RoundedBoxGeometry(.43, .49, .096, 2, .007), 'body'),
      at(paint(new BoxGeometry(.412, .472, .104), 'dark'), 0, 0, 0));
    for (const x of [-.17, .17]) parts.push(at(paint(new BoxGeometry(.032, .68, .032), 'dark'), x, -.565, 0),
      at(paint(new BoxGeometry(.04, .03, .4), 'dark'), x, -.905, 0));
    parts.push(at(paint(new BoxGeometry(.34, .028, .028), 'dark'), 0, -.76, 0));
  }
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}

function canvas(size) {
  if (typeof document === 'undefined') return null;
  const node = document.createElement('canvas');
  node.width = node.height = size;
  return node.getContext('2d');
}

function texture(context) {
  const map = new CanvasTexture(context.canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

function doorTexture(number, colour) {
  const c = canvas(sheet);
  if (!c) return null;
  // The same scratches every time: a rematch must not repaint the school.
  let seed = number * 7919;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (const [name, fill] of Object.entries(paints)) {
    c.fillStyle = fill;
    c.fillRect(404, cell(name)[1] - 40, 108, 80);
  }
  const {w, h} = door, enamel = c.createLinearGradient(0, 0, 0, h);
  enamel.addColorStop(0, '#8d917d');
  enamel.addColorStop(.7, '#7f8370');
  enamel.addColorStop(1, '#666756');
  c.fillStyle = enamel;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) {
    c.fillStyle = random() < .5 ? 'rgba(30,30,20,.07)' : 'rgba(215,215,190,.06)';
    c.fillRect(random() * w, random() * h, 1 + random() * 3, 1 + random() * 3);
  }
  // Rust under the vents and along the lower edge.
  for (let i = 0; i < 16; i++) {
    const x = random() * w, y = 330 + random() * 90, long = 20 + random() * 80;
    const drip = c.createLinearGradient(0, y, 0, y + long);
    drip.addColorStop(0, 'rgba(92,58,28,.34)');
    drip.addColorStop(1, 'rgba(92,58,28,0)');
    c.fillStyle = drip;
    c.fillRect(x, y, 2 + random() * 6, long);
  }
  // The pressed panel of the door: a dark groove with a lit lower lip.
  c.lineWidth = 3;
  c.strokeStyle = 'rgba(20,20,14,.55)';
  c.strokeRect(16, 16, w - 32, h - 32);
  c.strokeStyle = 'rgba(225,225,200,.22)';
  c.strokeRect(19, 19, w - 38, h - 38);
  // Number plate.
  c.fillStyle = '#23241d';
  c.fillRect(42, 40, 264, 224);
  c.fillStyle = '#ddd9c0';
  c.fillRect(47, 45, 254, 214);
  c.fillStyle = '#' + colour.toString(16).padStart(6, '0');
  c.fillRect(47, 45, 30, 214);
  c.fillStyle = '#14150f';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = '800 226px system-ui, sans-serif';
  c.fillText(String(number), 189, 160);
  c.fillStyle = '#55564a';
  for (const [x, y] of [[58, 55], [290, 55], [58, 249], [290, 249]]) {
    c.beginPath(); c.arc(x, y, 4.5, 0, Math.PI * 2); c.fill();
  }
  // Mains warning.
  c.lineJoin = 'round';
  c.beginPath(); c.moveTo(104, 292); c.lineTo(164, 396); c.lineTo(44, 396); c.closePath();
  c.fillStyle = '#d2a92f'; c.fill();
  c.lineWidth = 9; c.strokeStyle = '#17170f'; c.stroke();
  c.beginPath(); c.moveTo(112, 318); c.lineTo(88, 356); c.lineTo(103, 356); c.lineTo(95, 384); c.lineTo(121, 345); c.lineTo(105, 345); c.closePath();
  c.fillStyle = '#17170f'; c.fill();
  c.textAlign = 'left';
  c.font = '700 40px system-ui, sans-serif';
  c.fillText('220 В', 190, 316);
  c.font = '600 25px system-ui, sans-serif';
  c.fillText('ЩО-' + number, 191, 350);
  for (let i = 0; i < 4; i++) {
    c.fillStyle = 'rgba(12,12,8,.85)';
    c.fillRect(192, 376 + i * 14, 160, 6);
    c.fillStyle = 'rgba(230,230,205,.25)';
    c.fillRect(192, 382 + i * 14, 160, 2);
  }
  return texture(c);
}

// What shows by itself in the dark: the lamp, and very faintly the plate.
function glowTexture(lamp, plate) {
  const c = canvas(128);
  if (!c) return null;
  c.scale(.25, .25);
  c.fillStyle = '#000';
  c.fillRect(0, 0, sheet, sheet);
  c.fillStyle = plate;
  c.fillRect(47, 45, 254, 214);
  c.fillStyle = lamp;
  c.fillRect(404, cell('lamp')[1] - 40, 108, 80);
  return texture(c);
}

export function createCabinets(root, nodes, colours) {
  const geometries = new Map(), textures = [];
  const geometry = mounted => {
    if (!geometries.has(mounted)) geometries.set(mounted, cabinetGeometry(mounted));
    return geometries.get(mounted);
  };
  const broken = glowTexture('#ff5a1e', '#1c1b17'), repaired = glowTexture('#79d65c', '#000');
  textures.push(broken, repaired);
  const finish = (map, glow, colour) => {
    const material = new MeshStandardMaterial({map, color: colour, roughness: .52, metalness: .12,
      emissive: glow ? 0xffffff : 0, emissiveMap: glow, emissiveIntensity: 1.6});
    lightSchoolMaterial(material);
    return material;
  };
  const stations = nodes.map(({position, mounted, yaw}, index) => {
    const colour = colours[index % colours.length], map = doorTexture(index + 1, colour);
    textures.push(map);
    const material = finish(map, broken, 0xffffff), done = finish(map, repaired, 0x8f9188);
    const box = new Mesh(geometry(Boolean(mounted)), material);
    box.name = 'hunt-panel-' + (index + 1);
    box.position.copy(position);
    if (mounted) box.rotation.y = yaw; else box.position.y += .92;
    root.add(box);
    return {box, stand: null, mounted: Boolean(mounted), material, done, colour};
  });
  return {
    stations,
    update(done) {
      for (const [index, station] of stations.entries()) station.box.material = done.includes(index) ? station.done : station.material;
    },
    setCount(count) {
      for (const [index, {box}] of stations.entries()) box.visible = index < count;
    },
    dispose() {
      for (const shape of geometries.values()) shape.dispose();
      for (const {material, done} of stations) { material.dispose(); done.dispose(); }
      for (const map of textures) map?.dispose();
    },
  };
}

// A wall panel is a thing to walk around: without this a player at the wall
// looked over its lid from inside the door. Bends a step along a circle about
// the panel; whoever already stands nearer can always leave.
export const cabinetRoom = .47;
export function stepAroundCabinets(stations, position, step) {
  for (const {box, mounted} of stations) {
    if (!mounted || !box.visible || Math.abs(position.y - box.position.y) > 1) continue;
    const x = position.x - box.position.x, z = position.z - box.position.z;
    const now = Math.hypot(x, z), limit = Math.min(cabinetRoom, now);
    const nextX = x + step.x, nextZ = z + step.z, next = Math.hypot(nextX, nextZ);
    if (next >= limit || next < .001) continue;
    step.x = nextX / next * limit - x;
    step.z = nextZ / next * limit - z;
  }
  return step;
}
