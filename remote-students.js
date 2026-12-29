import {BoxGeometry, CapsuleGeometry, Group, Mesh, MeshBasicMaterial, SphereGeometry, Vector3} from 'three';
import {createStudentModels, emoteDuration} from './student.js';
import {createPoseTrack, createSnapshotClock} from './remote-timing.js';
import {createStudentActor} from './student-model.js';
import {createStudentAttention} from './student-attention.js';
import {poseCrouched, poseAirborne, poseDown, poseCarryingPeer} from './room-snapshots.js';

// `studentModel` is the loaded student glTF; without it players are drawn as simple shells.
export function createRemoteStudents(scene, makeMonster, studentModel = null, groundAt) {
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
  let carrying = new Set(), gripping = new Set(), gripContacts = null;
  const playback = createSnapshotClock();
  let dancers, currentRound, roomFallAuthority = false;
  const isDown = (actor, now) => actor.snapshotDown ?? ((actor.fallUntil ?? 0) > now);
  function anchorPose(actor, pose, body) {
    if (!Array.isArray(pose) || pose.length !== 4 || !pose.every(Number.isFinite)) return false;
    actor.track.rebase(pose, body);
    actor.root.position.fromArray(pose);
    actor.root.rotation.y = pose[3];
    return true;
  }
  const fallClips = ['fall', 'getup'].every(name =>
    studentModel?.animations.some(clip => clip.name === name));
  scene.add(shells);

  function create({id, role, team}) {
    const monster = (role === 'monitor' || role === 'seeker') && makeMonster?.();
    if (monster) {
      const actor = {root: monster.root, monster, track: createPoseTrack(), role};
      shells.add(actor.root);
      students.set(id, actor);
      return actor;
    }
    const seed = parseInt(id.slice(0, 2), 16) || 0;
    if (studentModel) {
      const model = createStudentActor(studentModel, {seed, team});
      const root = new Group();
      root.add(model.root);
      shells.add(root);
      const actor = {root, model, id, track: createPoseTrack(), role, team, speed: 0,
        attention: createStudentAttention(model.root, seed)};
      students.set(id, actor);
      return actor;
    }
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
    const actor = {root, legs, track: createPoseTrack(), phase: 0, role, team};
    students.set(id, actor);
    return actor;
  }

  const target = new Vector3();
  const viewer = new Vector3();
  let hasViewer = false;
  const pose = [0, 0, 0, 0];
  return {
    sync(peers, self, serverTime, arrival, round, authoritativeFall = false) {
      if (serverTime != null && !playback.receive(serverTime, arrival)) return false;
      roomFallAuthority = authoritativeFall;
      if (round != null && round !== currentRound) {
        if (currentRound != null) {
          for (const actor of students.values()) {
            actor.attention?.restore();
            actor.fallUntil = actor.tilt = 0;
            delete actor.snapshotDown;
            actor.root.rotation.z = 0;
            if (actor.model?.clip === 'fall' || actor.model?.clip === 'getup') actor.model.stop();
          }
        }
        currentRound = round;
      }
      const active = new Set();
      let changed = false;
      hasViewer = false;
      for (const peer of peers) {
        const {id, pose, role, team, body} = peer;
        if (id === self) {
          // Use only the self pose already present in the accepted room snapshot.
          hasViewer = Boolean(pose?.length >= 3 && Number.isFinite(pose[0]) &&
            Number.isFinite(pose[1]) && Number.isFinite(pose[2]));
          if (hasViewer) viewer.fromArray(pose);
          continue;
        }
        if (!pose) continue;
        active.add(id);
        let student = students.get(id);
        if (student && (student.role !== role || student.team !== team)) {
          shells.remove(student.root);
          student.monster?.dispose();
          student.model?.dispose();
          student = null;
        }
        student ??= create(peer);
        if (student.track.push(serverTime, pose, body)) {
          student.root.position.fromArray(pose);
          student.root.rotation.y = pose[3];
          changed = true;
        }
        if (roomFallAuthority) {
          const down = Boolean(body & poseDown);
          if (down !== isDown(student, performance.now())) {
            student.attention?.restore();
            if (down && fallClips) student.model?.update(0, {fallen: true});
            changed = anchorPose(student, pose, body) || changed;
          }
          student.snapshotDown = down;
          student.fallUntil = 0;
        } else {
          delete student.snapshotDown;
          if (body & poseDown) student.fallUntil = performance.now() + 1900;
          else if (student.fallUntil && student.fallUntil <= performance.now()) student.fallUntil = 0;
        }
      }
      for (const [id, student] of students) {
        if (active.has(id)) continue;
        shells.remove(student.root);
        students.delete(id);
        student.monster?.dispose();
        student.model?.dispose();
        changed = true;
      }
      return changed;
    },
    monitorOf(id) { return students.get(id)?.monster; },
    fall(id, pose) {
      const actor = students.get(id);
      if (!actor || actor.monster) return;
      if (roomFallAuthority) actor.snapshotDown = true;
      actor.fallUntil = performance.now() + 1200;
      actor.attention?.restore();
      anchorPose(actor, pose, poseDown);
      // Events can arrive together before a slow renderer paints; latch the fall
      // edge so the accepted stand can still select recovery on the next frame.
      if (fallClips) actor.model?.update(0, {fallen: true});
    },
    stand(id, pose) {
      const actor = students.get(id);
      if (!actor) return;
      actor.fallUntil = 0;
      if (roomFallAuthority) actor.snapshotDown = false;
      anchorPose(actor, pose, 0);
    },
    emote(id, emote) {
      const actor = students.get(id);
      if (!actor || actor.monster) return;
      if (actor.model) {
        actor.emote = emote;
        actor.emoteTime = 0;
        return;
      }
      dancers ??= createStudentModels();
      actor.dancer ??= dancers.create(parseInt(id.slice(0, 2), 16));
      actor.emote = emote;
      actor.emoteTime = 0;
      actor.root.add(actor.dancer.root);
      for (const child of actor.root.children) child.visible = child === actor.dancer.root;
    },
    // Ids of the players the server says are holding a piece.
    setCarrying(ids, grips = new Set(), contacts = null) { carrying = ids; gripping = grips; gripContacts = contacts; },
    operatorActor(id) { return students.get(id); },
    positionOf(id) { return students.get(id)?.root.position; },
    review() {
      return [...students].map(([id, actor]) => {
        const {root, model, fallUntil} = actor, now = performance.now();
        return {id, position: root.position.toArray(), tilt: root.rotation.z, fallUntil, now, falling: isDown(actor, now), clip: model?.clip};
      });
    },
    // `here` is where this player stands right now: the room's word for it comes a moment later.
    update(dt, now, here = hasViewer ? viewer : null) {
      const time = playback.at(now);
      if (time == null) return false;
      let dirty = false;
      for (const actor of students.values()) {
        const {root, track, legs, monster} = actor;
        const body = track.sample(time, pose);
        target.fromArray(pose);
        const distance = root.position.distanceTo(target);
        const down = isDown(actor, now);
        const skeletalFall = fallClips && Boolean(actor.model);
        const tilt = down && !monster && !skeletalFall ? Math.PI / 2 : 0;
        actor.tilt = (actor.tilt ?? 0) + (tilt - (actor.tilt ?? 0)) * Math.min(1, dt * 12);
        root.rotation.z = actor.tilt;
        if (down && !skeletalFall) {
          // A networked tumble: hold the last accepted feet and lie the model down.
          root.position.copy(target);
          root.rotation.y = pose[3];
          dirty = true;
          continue;
        }
        if (actor.model) {
          // Use horizontal motion for stride. Older room servers only report positions.
          const step = Math.max(dt, .001);
          const dx=target.x-root.position.x, dz=target.z-root.position.z;
          actor.speed += (Math.hypot(dx,dz) / step - actor.speed) * Math.min(1, dt * 9);
          const rise = Math.abs(target.y - root.position.y) / step;
          const angle = pose[3] - root.rotation.y;
          root.position.copy(target);
          root.rotation.y += Math.atan2(Math.sin(angle), Math.cos(angle)) * Math.min(1, dt * 16);
          if (actor.emote) {
            actor.emoteTime += dt;
            if (actor.emoteTime > emoteDuration) actor.emote = null;
          }
          // Preserve per-frame network interpolation, but sample distant skeletons
          // at up to 15 Hz. Hysteresis prevents jitter around the distance cutoff.
          const viewDistance = hasViewer ? viewer.distanceToSquared(root.position) : 0;
          // Two people on one spot: never show the inside of the other one's head.
          root.visible = !here || down || here.distanceToSquared(root.position) >= (root.visible ? .30 : .36) ** 2;
          actor.farAnimation = hasViewer && viewDistance >= (actor.farAnimation ? 20 : 24) ** 2;
          const holdingPeer = Boolean(body & poseCarryingPeer);
          actor.crouched = Boolean(body & poseCrouched);
          actor.down = down;
          const yaw = root.rotation.y;
          actor.attention?.restore();
          actor.model.update(dt, {
            yaw, forward:-dx*Math.sin(yaw)-dz*Math.cos(yaw), right:dx*Math.cos(yaw)-dz*Math.sin(yaw),
            groundX:target.x, groundY:target.y, groundZ:target.z, groundAt:viewDistance<81 ? groundAt : null,
            speed: actor.speed < .08 ? 0 : actor.speed,
            fallen: down,
            crouched: Boolean(body & poseCrouched),
            carry: carrying.has(actor.id) || holdingPeer,
            gripping: gripping.has(actor.id) || holdingPeer,
            air: body === undefined ? rise > 1.6 : Boolean(body & poseAirborne),
            emote: actor.emote,
          }, actor.farAnimation ? 1 / 15 : 0);
          const handIK = actor.model.setFurnitureGrip(actor.farAnimation || !gripping.has(actor.id) ? null : gripContacts?.get(actor.id), dt);
          actor.attention?.pose(dt, pose[3], yaw, actor.speed, viewDistance,
            handIK || gripping.has(actor.id) || holdingPeer || carrying.has(actor.id) ? null : actor.model.clip);
          dirty = true;
          continue;
        }
        const move = distance > .0001;
        const angle = pose[3] - root.rotation.y;
        const turn = Math.atan2(Math.sin(angle), Math.cos(angle));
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
        if (!move && Math.abs(turn) < .002 && Math.abs(legs?.[0].rotation.x ?? 0) < .002) continue;
        root.position.copy(target);
        if (monster) {
          monster.walk(dt, distance, pose[3], distance > dt * 3.3);
          dirty = true;
          continue;
        }
        root.rotation.y = pose[3];
        const blend = 1 - Math.exp(-dt * 19);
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
      for (const {monster, model} of students.values()) { monster?.dispose(); model?.dispose(); }
      for (const geometry of [jacket, head, leg, shirt]) geometry.dispose();
      for (const surface of [...shades, ...faces, ...Object.values(teams), shoes, linen]) surface.dispose();
    }
  };
}
