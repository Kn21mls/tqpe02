import {Group, Mesh, MeshStandardMaterial, LatheGeometry, Vector2, MathUtils, BoxGeometry} from 'three';

// Stack elliptical rings to shape cloth folds, the toe box and the raised heel.
function profile(rings, depth = 1) {
  const geometry = new LatheGeometry(rings.map(([y, radius]) => new Vector2(radius, y)), 16);
  const vertices = geometry.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    const [, , offset = 0, stretch = depth] = rings[i % rings.length];
    vertices.setZ(i, vertices.getZ(i) * stretch + offset);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function createPlayerLegs() {
  const root = new Group();
  const material = (color, roughness) => new MeshStandardMaterial({color, roughness});
  const cloth = material(0x404a5b, 1), leather = material(0x383738, .64);
  const rubber = material(0xb6b1a7, .9), laces = material(0xd2caba, .98);
  const thigh = profile([[-.31,.063],[-.28,.072],[-.15,.083],[-.04,.091],[.04,.088],[.045,0]], .98);
  const calf = profile([[-.27,.061],[-.255,.07],[-.24,.064],[-.22,.069],[-.12,.062],[-.035,.075],[.028,.069]]);
  const sole = profile([[0,0,-.052],[0,.05,-.052,2.3],[.008,.054,-.052,2.3],[.024,.054,-.052,2.3],[.026,0,-.052]]);
  const shoe = profile([[.022,.053,-.052,2.29],[.039,.052,-.052,2.28],[.055,.049,-.045,2.16],[.073,.044,-.023,1.74],[.087,.043,.004,1.22],[.092,0,.008]]);
  const lace = new BoxGeometry(.061,.004,.007);
  function part(parent, geometry, surface) {
    const mesh = new Mesh(geometry, surface);
    parent.add(mesh);
    return mesh;
  }
  // The jacket continues above the hips behind the viewpoint when looking straight down.
  const jacket = part(root, profile([[.652,0,.24],[.652,.146,.24,.62],[.674,.151,.24,.62],
    [.71,.148,.25,.65],[.84,.151,.28,.68],[1.09,.163,.34,.65],[1.13,0,.34]]), cloth);
  jacket.name = 'Uniform jacket';
  const legs = [-1, 1].map(side => {
    const hip = new Group(), knee = new Group(), ankle = new Group();
    root.add(hip); hip.position.set(side * .092, .676, .16);
    hip.add(knee); knee.position.y = -.30;
    knee.add(ankle); ankle.position.y = -.29;
    part(hip, thigh, cloth);
    part(knee, calf, cloth);
    part(ankle, sole, rubber).position.y = -.081;
    part(ankle, shoe, leather).position.y = -.081;
    for (let i = 0; i < 3; i++) {
      const strip = part(ankle, lace, laces);
      strip.position.set(0,-.009 + i * .005,-.092 + i * .016);
      strip.rotation.z = side * (i % 2 ? -.04 : .04);
    }
    return {hip,knee,ankle,side};
  });

  let phase = 0, stride = 0, sideways = 0, bend = 0;
  function pose() {
    for (const {hip,knee,ankle,side} of legs) {
      const swing = side * Math.sin(phase);
      const lift = Math.max(0, side * Math.cos(phase)) * Math.hypot(stride,sideways);
      hip.position.y = .676 - .13 * bend;
      hip.rotation.x = .14 + stride * swing + lift * .25 + .61 * bend;
      hip.rotation.z = side * .045 + sideways * swing;
      knee.rotation.x = -.10 - lift * .68 - 1.12 * bend;
      ankle.rotation.x = -(hip.rotation.x + knee.rotation.x) * .85;
      ankle.rotation.z = -hip.rotation.z;
    }
  }
  function reset() { phase = stride = sideways = bend = 0; pose(); }
  function update(dt, forward, right, running, posture = 0) {
    const distance = Math.hypot(forward,right);
    const gain = running ? .75 : .48;
    const target = value => distance > .00001 ? value / distance * gain : 0;
    const approach = (current, goal) => Math.abs(current-goal) < .002 ? goal : MathUtils.damp(current,goal,16,dt);
    const next = approach(stride,target(forward)), lateral = approach(sideways,target(right));
    const nextBend = approach(bend, posture);
    if (!distance && next === stride && lateral === sideways && bend === nextBend) return false;
    bend = nextBend;
    phase = (phase + distance * Math.PI / (running ? .82 : .63)) % (Math.PI * 2);
    stride = next; sideways = lateral;
    pose();
    return true;
  }
  return {root,reset,update};
}
