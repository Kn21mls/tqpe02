import {Group, Mesh, MeshBasicMaterial, PerspectiveCamera, SphereGeometry} from 'three';
import {createOperatorsProjection} from './operators-projection.js';
import {createStudentActor} from './student-model.js';
import {poseAirborne, poseCrouched} from './room-snapshots.js';
import {createUnknownStudent} from './unknown-student.js';
import {createStudentModels, emoteDuration} from './student.js';

// Clip review reuses the school scene. This isolated layer must not change
// live player pose, collision, door state, media permissions or map assets.
export function createOperatorsWorldReplay(scene, studentModel) {
  const camera = new PerspectiveCamera();
  const gaze = {yaw:0, pitch:0};
  const markers = new Group();
  const geometry = new SphereGeometry(.10, 8, 6);
  const actorMaterial = new MeshBasicMaterial({color:0x9fbac4, depthTest:true});
  const eventMaterial = new MeshBasicMaterial({color:0xe7a757, depthTest:true});
  const actors = Array.from({length:3}, () => new Mesh(geometry, actorMaterial));
  const event = new Mesh(geometry, eventMaterial);
  const panel = [...actors, event];
  markers.add(...panel);
  markers.visible = false;
  scene.add(markers);
  let pose, openDoors, clip, previousAt, projection, projectionFrame;
  const models = new Map();
  let witness, silhouette, fallback;
  function clearModels() {
    silhouette?.dispose();
    witness?.dispose?.();
    fallback?.dispose();
    silhouette = witness = fallback = null;
    for (const actor of models.values()) { markers.remove(actor.root); actor.dispose(); }
    models.clear();
  }

  return {
    turn(dx,dy) {
      gaze.yaw = Math.max(-1.95, Math.min(1.95, gaze.yaw - dx));
      gaze.pitch = Math.max(-.94, Math.min(.94, gaze.pitch - dy));
    },
    faceScreen() { gaze.yaw = gaze.pitch = 0; },
    setFrame(frame) {
      pose = frame?.camera;
      projectionFrame = frame;
      if (!frame) { projection?.dispose(); projection = undefined; }
      openDoors = frame?.doors;
      markers.visible = !!pose;
      if (!frame) { clearModels(); clip = previousAt = undefined; return; }
      if (clip !== frame.clipId || (previousAt != null && frame.at < previousAt)) {
        clearModels();
        previousAt = undefined;
      }
      clip = frame.clipId;
      const dt = previousAt === undefined ? .2 : Math.min(.2, Math.max(0, (frame.at - previousAt) / 1000));
      previousAt = frame.at;
      for (const actor of models.values()) actor.root.visible = false;
      for (const [index, mesh] of actors.entries()) {
        const recorded = frame.actors[index];
        mesh.visible = !!recorded;
        if (!recorded) continue;
        const [id, lens, motion] = recorded;
        mesh.position.fromArray(lens);
        if (!studentModel || !motion) continue;
        let actor = models.get(id);
        if (!actor) {
          actor = createStudentActor(studentModel, {seed:Number.parseInt(id.slice(0, 2), 16) || 0});
          models.set(id, actor);
          markers.add(actor.root);
        }
        mesh.visible = false;
        actor.root.position.set(lens[0], motion.feet, lens[2]);
        actor.root.rotation.y = lens[3];
        actor.root.visible = true;
        const captured = frame.events.findLast(event => event.animation?.id === id &&
          frame.at - event.at < emoteDuration * 1000);
        if (captured && !(motion.flags & poseAirborne)) {
          // Advance clip weights as well as seeking the action. Seeking alone
          // leaves a freshly faded-in action at zero weight for the entire take.
          actor.update(dt, {emote:captured.animation.emote});
          actor.emote(captured.animation.emote, (frame.at - captured.at) / 1000);
        }
        else actor.update(dt,{speed:motion.speed,crouched:Boolean(motion.flags & poseCrouched),air:Boolean(motion.flags & poseAirborne)});
      }
      if (frame.witness && !witness) {
        witness = studentModel ? createStudentActor(studentModel) : (fallback = createStudentModels()).create();
        if (studentModel) witness.update(.47, {speed:0});
        silhouette = createUnknownStudent(markers, witness, () => null);
      }
      if (witness) {
        witness.root.visible = !!frame.witness;
        if (frame.witness) {
          witness.root.position.fromArray(frame.witness);
          witness.root.rotation.y = frame.witness[3];
        }
      }
      const latest = frame.events.at(-1);
      event.visible = !studentModel && !latest?.witness && !!latest && frame.at - latest.at <= 750;
      if (event.visible) event.position.fromArray(latest.position);
    },
    view(live) {
      if (!pose) return null;
      camera.copy(live, false);
      camera.position.fromArray(pose);
      camera.rotation.set(pose[4] ?? 0, pose[3], 0, 'YXZ');
      camera.updateMatrixWorld();
      return camera;
    },
    get projectedFrames() { return projection?.frames ?? 0; },
    project(renderer, lens, keys, map, seat, economy, draw) {
      if (!seat || !map?.operatorsReview ||
          (projectionFrame && (!projectionFrame.manifest || projectionFrame.manifest !== map.version))) return false;
      projection ??= createOperatorsProjection(scene, map.operatorsReview, seat, economy);
      if (!projection) return false;
      projection.project(renderer, lens, projectionFrame,
        optical => this.withDoors(keys, () => renderer.render(scene, optical)), viewer => {
          const visible = markers.visible;
          markers.visible = false;
          try { draw(viewer); }
          finally { markers.visible = visible; }
        }, gaze);
      return true;
    },
    withDoors(keys, draw) {
      if (!openDoors || !keys) return draw();
      const open = new Map(openDoors);
      const edited = [];
      try {
        for (const [id, hinge] of keys) {
          const angle = (open.get(id) ?? 0) * Math.PI / 2;
          if (Math.abs(hinge.rotation.y - angle) < 1e-7) continue;
          edited.push([hinge, hinge.rotation.y]);
          hinge.rotation.y = angle;
          hinge.updateMatrix();
          hinge.updateMatrixWorld(true);
        }
        return draw();
      } finally {
        for (const [hinge, angle] of edited) {
          hinge.rotation.y = angle;
          hinge.updateMatrix();
          hinge.updateMatrixWorld(true);
        }
      }
    },
    dispose() {
      projection?.dispose();
      projection = projectionFrame = undefined;
      clearModels();
      scene.remove(markers);
      geometry.dispose();
      actorMaterial.dispose();
      eventMaterial.dispose();
      pose = null;
    },
  };
}
