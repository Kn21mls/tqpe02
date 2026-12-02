import {BoxGeometry, CapsuleGeometry, Group, Mesh, MeshBasicMaterial, SphereGeometry, Vector3} from 'three';
import {createStudentModels, emoteDuration} from './student.js';

export function createRemoteStudents(scene, makeMonster) {
  const shells = new Group();
  const jacket = new CapsuleGeometry(.19, .38, 3, 7);
  const head = new SphereGeometry(.13, 10, 7);
  const leg = new BoxGeometry(.115, .66, .14);
  const shirt = new BoxGeometry(.12, .32, .02);
  const shades = [0x324361, 0x2c4252, 0x35464d].map(color => new MeshBasicMaterial({color}));
  const faces = [0xb58a71, 0xcc9f80, 0xa77964].map(color => new MeshBasicMaterial({color}));
  const shoes = new MeshBasicMaterial({color: 0x21242b});
  const teams = {blue: new MeshBasicMaterial({color: 0x476db8}), red: new MeshBasicMaterial({color: 0xa24546})};
  const linen = new MeshBasicMaterial({color: 0xdedede});
  const students = new Map();
  let dancers;
  scene.add(shells);

  function create({id, role, team}) {
    const monster = (role === 'monitor' || role === 'seeker') && makeMonster?.();
    if (monster) {
      const actor = {root: monster.root, monster, target: new Vector3(), facing: 0, role};
      shells.add(actor.root);
      students.set(id, actor);
      return actor;
    }
    const seed = parseInt(id.slice(0, 2), 16) || 0;
    const root = new Group();
    const body = new Mesh(jacket, teams[team] ?? shades[seed % shades.length]);
    const face = new Mesh(head, faces[seed % faces.length]);
    const bib = new Mesh(shirt, linen);
    body.position.y = 1;
    face.position.y = 1.46;
    bib.position.set(0, 1.05, -.185);
    const legs = [-1, 1].map(sign => {
      const pivot = new Group(), part = new Mesh(leg, shoes);
      pivot.position.set(sign * .083, .69, .014);
      part.position.y = -.34;
      pivot.add(part);
      return pivot;
    });
    root.add(body, face, bib, ...legs);
    shells.add(root);
    const actor = {root, legs, target: new Vector3(), facing: 0, phase: 0, role, team};
    students.set(id, actor);
    return actor;
  }

  const old = new Vector3();
  return {
    sync(peers, self) {
      const active = new Set();
      let changed = false;
      for (const peer of peers) {
        const {id, pose, role, team} = peer;
        if (id === self || !pose) continue;
        active.add(id);
        let student = students.get(id);
        if (student && (student.role !== role || student.team !== team)) {
          shells.remove(student.root);
          student.monster?.dispose();
          student = null;
        }
        student ??= create(peer);
        student.target.fromArray(pose);
        student.facing = pose[3] || 0;
        if (!student.initialized || student.root.position.distanceToSquared(student.target) > 36) {
          student.root.position.copy(student.target);
          student.root.rotation.y = student.facing;
          student.initialized = changed = true;
        }
      }
      for (const [id, student] of students) {
        if (active.has(id)) continue;
        shells.remove(student.root);
        students.delete(id);
        student.monster?.dispose();
        changed = true;
      }
      return changed;
    },
    emote(id, emote) {
      const actor = students.get(id);
      if (!actor || actor.monster) return;
      dancers ??= createStudentModels();
      actor.dancer ??= dancers.create(parseInt(id.slice(0, 2), 16));
      actor.emote = emote;
      actor.emoteTime = 0;
      actor.root.add(actor.dancer.root);
      for (const child of actor.root.children) child.visible = child === actor.dancer.root;
    },
    update(dt) {
      let dirty = false;
      for (const actor of students.values()) {
        const {root, target, facing, legs, monster} = actor;
        old.copy(root.position);
        const move = root.position.distanceToSquared(target) > .00001;
        const delta = Math.atan2(Math.sin(facing - root.rotation.y), Math.cos(facing - root.rotation.y));
        if (actor.emote) {
          actor.emoteTime += dt;
          actor.dancer.emote(actor.emote, actor.emoteTime);
          if (actor.emoteTime > emoteDuration) {
            actor.emote = null;
            root.remove(actor.dancer.root);
            for (const child of root.children) child.visible = true;
          }
          dirty = true;
        }
        if (!move && Math.abs(delta) < .002 && Math.abs(legs?.[0].rotation.x ?? 0) < .002) continue;
        const blend = 1 - Math.exp(-dt * 19);
        root.position.lerp(target, blend);
        const distance = root.position.distanceTo(old);
        if (monster) {
          monster.walk(dt, distance, facing, distance > dt * 3.3);
          dirty = true;
          continue;
        }
        root.rotation.y += delta * blend;
        actor.phase = (actor.phase + distance * 8) % (Math.PI * 2);
        legs[0].rotation.x += ((move ? Math.sin(actor.phase) * .34 : 0) - legs[0].rotation.x) * blend;
        legs[1].rotation.x = -legs[0].rotation.x;
        dirty = true;
      }
      return dirty;
    },
    dispose() {
      scene.remove(shells);
      dancers?.dispose();
      for (const {monster} of students.values()) monster?.dispose();
      for (const geometry of [jacket, head, leg, shirt]) geometry.dispose();
      for (const surface of [...shades, ...faces, ...Object.values(teams), shoes, linen]) surface.dispose();
    }
  };
}
