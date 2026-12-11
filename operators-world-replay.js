import {Group, Mesh, MeshBasicMaterial, PerspectiveCamera, SphereGeometry} from 'three';
import {createStudentActor} from './student-model.js';
import {poseAirborne, poseCrouched} from './room-snapshots.js';
import {emoteDuration} from './student.js';

// Clip review reuses the school scene. This isolated layer must not change
// live player pose, collision, door state, media permissions or map assets.
export function createOperatorsWorldReplay(scene, studentModel) {
  const camera = new PerspectiveCamera();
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
  let pose, openDoors, clip, previousAt, apparition;
  const models = new Map();
  function clearModels() {
    for (const actor of models.values()) { markers.remove(actor.root); actor.dispose(); }
    models.clear();
    if (apparition) {
      markers.remove(apparition.actor.root);
      apparition.actor.dispose();
      apparition=undefined;
    }
  }

  return {
    setFrame(frame) {
      pose = frame?.camera;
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
        if (captured && !(motion.flags & poseAirborne)) actor.emote(captured.animation.emote, (frame.at - captured.at) / 1000);
        else actor.update(dt,{speed:motion.speed,crouched:Boolean(motion.flags & poseCrouched),air:Boolean(motion.flags & poseAirborne)});
      }
      const ghost=frame.apparition;
      if (apparition) apparition.actor.root.visible=false;
      if (ghost && studentModel) {
        const [x,y,z,yaw,seed,emote,elapsed]=ghost;
        if (!apparition || apparition.seed!==seed) {
          if (apparition) { markers.remove(apparition.actor.root); apparition.actor.dispose(); }
          apparition={seed,actor:createStudentActor(studentModel,{seed})};
          markers.add(apparition.actor.root);
        }
        const actor=apparition.actor;
        actor.root.position.set(x,y,z);
        actor.root.rotation.y=yaw;
        actor.root.visible=true;
        actor.emote(emote,Math.max(0,elapsed)/1000);
      }
      const latest = frame.events.at(-1);
      event.visible = !!latest && frame.at - latest.at <= 750;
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
      clearModels();
      scene.remove(markers);
      geometry.dispose();
      actorMaterial.dispose();
      eventMaterial.dispose();
      pose = null;
    },
  };
}
