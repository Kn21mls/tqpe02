import {
  BoxGeometry, CapsuleGeometry, Group, Mesh, MeshStandardMaterial, MathUtils, SphereGeometry,
} from 'three';

export const emoteIds = ['heel-step', 'side-step', 'hinges', 'wave', 'clap'];
export const emoteDuration = 4;

export function createStudentModels() {
  const geometries = new Set(), materials = new Set();
  function box(x, y, z) {
    const geometry = new BoxGeometry(x, y, z);
    geometries.add(geometry);
    return geometry;
  }
  function oval(x, y, z) {
    const geometry = new SphereGeometry(1, 10, 7).scale(x, y, z);
    geometries.add(geometry);
    return geometry;
  }
  function capsule(radius, length) {
    const geometry = new CapsuleGeometry(radius, length, 3, 7);
    geometries.add(geometry);
    return geometry;
  }
  function color(value) {
    const surface = new MeshStandardMaterial({color: value, roughness: 0.88});
    materials.add(surface);
    return surface;
  }
  const navy = color(0x18243b), trousers = color(0x171c28), white = color(0xf0eeee),
    burgundy = color(0x851c36), gold = color(0xdcb667), teal = color(0x1d5147),
    shoes = color(0x252326), eyes = color(0x22191c);
  const skin = [0xc48c69, 0xa76d52, 0xd6a17b, 0x93614e].map(color);
  const hair = [0x252021, 0x302625, 0x38281d].map(color);
  const chest = box(0.31, 0.41, 0.17), lapel = box(0.044, 0.30, 0.014), shirt = box(0.127, 0.38, 0.027);
  const tie = box(0.039, 0.253, 0.015), stripe = box(0.046, 0.006, 0.004), knot = box(0.034, 0.041, 0.020);
  const patch = oval(.035, .039, .008), patchDetail = oval(.017, .019, .003);
  const head = oval(0.103, 0.134, 0.098), hairCap = oval(0.108, 0.093, 0.1), hairBack = oval(0.096, 0.099, 0.07);
  const neck = capsule(.041, .025), hand = oval(.032, .055, .027);
  const eye = oval(.008, .007, .004);
  const upperArm = capsule(.046, .15), forearm = capsule(.04, .15);
  const upperLeg = capsule(.065, .30), shin = capsule(.052, .32);
  const foot = oval(.056, .044, .107);

  function create(index = 0) {
    const root = new Group(), body = new Group();
    const complexion = skin[index % skin.length], hairstyle = hair[index % hair.length];
    root.add(body);
    function part(parent, geometry, surface, x, y, z) {
      const mesh = new Mesh(geometry, surface);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    }
    function joint(parent, x, y, z) {
      const hinge = new Group();
      hinge.position.set(x, y, z);
      parent.add(hinge);
      return hinge;
    }
    // The rig's face points along local −Z.
    part(body, chest, navy, 0, 1.057, 0);
    part(body, shirt, white, 0, 1.067, -.082);
    part(body, tie, burgundy, 0, 1.054, -.105).rotation.z = -.035;
    part(body, knot, burgundy, 0, 1.199, -.108).rotation.z = .23;
    for (let i = 0; i < 8; i++) part(body, stripe, i % 2 ? white : navy, 0, .95 + i * .028, -.115).rotation.z = -.46;
    for (const side of [-1, 1]) part(body, lapel, navy, side * .068, 1.09, -.1).rotation.z = side * .23;
    part(body, patch, teal, .108, 1.13, -.09);
    part(body, patchDetail, gold, .108, 1.132, -.099);
    part(body, neck, complexion, 0, 1.283, 0);
    const face = joint(body, 0, 1.423, 0);
    part(face, head, complexion, 0, 0, 0);
    part(face, hairCap, hairstyle, 0, .072, .01);
    if (index % 3 === 1) part(face, hairBack, hairstyle, 0, -.045, .059);
    for (const side of [-1, 1]) part(face, eye, eyes, side * .035, .003, -.092);

    const arms = [], legs = [];
    for (const side of [-1, 1]) {
      const shoulder = joint(body, side * .179, 1.216, 0);
      const elbow = joint(shoulder, 0, -.237, 0);
      part(shoulder, upperArm, navy, 0, -.115, 0);
      part(elbow, forearm, navy, 0, -.098, 0);
      part(elbow, hand, complexion, 0, -.225, 0);
      arms.push({shoulder, elbow, side});
      const hip = joint(body, side * .079, .887, .005);
      const knee = joint(hip, 0, -.389, 0);
      part(hip, upperLeg, trousers, 0, -.185, 0);
      part(knee, shin, trousers, 0, -.20, 0);
      part(knee, foot, shoes, 0, -.45, -.046);
      legs.push({hip, knee, side});
    }

    function pose(phase, stride, emote = '', elapsed = 0) {
      const t = elapsed * Math.PI * 2;
      const beat = Math.sin(t * 1.75), alternate = Math.cos(t * 1.75);
      body.rotation.set(0, 0, 0);
      body.position.set(0, 0, 0);
      face.rotation.set(0, 0, 0);
      for (const {shoulder, elbow, side} of arms) {
        shoulder.rotation.set(-side * Math.sin(phase) * stride * 0.6, 0, side * .12);
        elbow.rotation.set(-.15, 0, 0);
      }
      for (const {hip, knee, side} of legs) {
        hip.rotation.set(side * Math.sin(phase) * stride, 0, 0);
        knee.rotation.x = Math.max(0, -side * Math.sin(phase)) * stride * 0.8;
      }
      if (emote === 'heel-step' || emote === 'side-step') {
        body.position.y = .038 * Math.abs(beat);
        body.rotation.z = beat * .12;
        for (const {hip, knee, side} of legs) {
          hip.rotation.x = side * beat * .46;
          hip.rotation.z = emote === 'side-step' ? side * (.15 + .18 * alternate) : 0;
          knee.rotation.x = Math.max(0, side * alternate) * .58;
        }
        for (const {shoulder, elbow, side} of arms) {
          shoulder.rotation.x = -side * beat * .48;
          elbow.rotation.x = -.7;
        }
      } else if (emote === 'hinges') {
        const tick = Math.floor(elapsed * 7);
        body.rotation.y = Math.sin(tick * .8) * .35;
        face.rotation.z = .15 * Math.cos(tick);
        for (const {shoulder, elbow, side} of arms) {
          shoulder.rotation.x = -Math.PI * .42 + side * Math.sin(tick) * .25;
          shoulder.rotation.z = side * .43;
          elbow.rotation.x = Math.sin(tick + side) < 0 ? -.3 : -1.3;
        }
      } else if (emote === 'plane-toss') {
        const release = MathUtils.smoothstep(elapsed, .02, .30);
        arms[1].shoulder.rotation.set(-.68 - release * 1.12, 0, .21);
        arms[1].elbow.rotation.x = -1.6 + release * 1.47;
        body.rotation.y = .22 - .36 * release;
      } else if (emote === 'wave') {
        arms[1].shoulder.rotation.set(-2.45, .15, .48);
        arms[1].elbow.rotation.set(-.35, 0, .5 * Math.sin(t * 2.4));
      } else if (emote === 'clap') {
        for (const {shoulder, elbow, side} of arms) {
          shoulder.rotation.set(-1.13, 0, side * (.22 + .27 * (1 + beat)));
          elbow.rotation.set(-.6, side * (.48 + .43 * alternate), 0);
        }
      }
    }
    let phase = 0, stride = 0, headTurn = 0;
    return {
      root,
      walk(dt, distance, angle) {
        const target = MathUtils.clamp(distance / Math.max(dt, .001) / 1.3, 0, .8);
        stride = Math.abs(stride - target) < .01 ? target : MathUtils.damp(stride, target, 12, dt);
        phase = (phase + distance * 10) % (Math.PI * 2);
        const delta = Math.atan2(Math.sin(angle - root.rotation.y), Math.cos(angle - root.rotation.y));
        root.rotation.y += delta * (1 - Math.exp(-dt * 13));
        pose(phase, stride);
      },
      emote(id, time) { pose(0, 0, id, time); },
      lookAt(point, dt) {
        const dx = point.x - root.position.x, dz = point.z - root.position.z;
        const angle = Math.atan2(-dx, -dz) - root.rotation.y;
        const turn = MathUtils.clamp(Math.atan2(Math.sin(angle), Math.cos(angle)), -.85, .85);
        headTurn = MathUtils.damp(headTurn, turn, 7, dt);
        face.rotation.y = headTurn;
        const incline = Math.atan2(point.y - root.position.y - 1.42, Math.hypot(dx, dz));
        face.rotation.x = MathUtils.clamp(incline, -.35, .35);
      },
    };
  }
  return {
    create,
    dispose() {
      for (const geometry of geometries) geometry.dispose();
      for (const surface of materials) surface.dispose();
    },
  };
}
