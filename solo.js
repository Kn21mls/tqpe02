import {DoubleSide, Group, Mesh, MeshBasicMaterial, Vector3} from 'three';
import {createStudentModels, emoteDuration, emoteIds} from './student.js';
import {createStudentActor} from './student-model.js';
import {createRoomMemory} from './room-memory.js';
import {createHorrorDirector} from './horror-director.js';
import {createUnknownStudent} from './unknown-student.js';
import {paperPlaneGeometry} from './school-items.js';

const forward = new Vector3(0, 0, -1);
export const directorMode = ({mode, lan, networkMode, schoolLobby}) =>
  mode === 'solo' && !lan && !networkMode && !schoolLobby;

export function createSoloSession({scene, hit, onStatus, observer = true, studentModel = null, unknownStudentModel = null, onObserverStep, onRecognized, directed = true, directorRandom = Math.random, corridorCue,
  roomTone, hearBuilding, intensity = () => 1, opening = 0, confirmDraw = false, available = () => true, awaitWitness = false}) {
  const lights = directed ? corridorCue : null;
  const actors = new Group();
  const models = createStudentModels();
  // The emote dancer uses the skinned student when it has loaded, the procedural rig otherwise.
  const dancer = studentModel ? createStudentActor(studentModel, {seed: 0}) : models.create();
  dancer.root.scale.setScalar(1.06);
  dancer.root.visible = false;
  actors.add(dancer.root);
  // A fast start plays before the watcher's model has arrived: `meetWitness` adds him.
  let witness = null, presence = null, memory = null, director = null;
  function raiseWitness(unknownStudentModel, opening) {
    const witnessModel = unknownStudentModel ?? studentModel;
    witness = observer && witnessModel ? createStudentActor(witnessModel, {authored: !!unknownStudentModel}) : null;
    // One still pose. The watcher never runs a permanent animation loop.
    witness?.update(.47,{speed:0});
    presence = observer ? createUnknownStudent(actors, witness ?? models.create(), hit,
      {onStep: onObserverStep, onRecognized: directed ? onRecognized : undefined, directed, random: directorRandom, confirmDraw, authored: !!unknownStudentModel}) : null;
    memory = presence && directed && roomTone ? createRoomMemory(hit, roomTone, directorRandom, hearBuilding) : null;
    director = presence && directed ? createHorrorDirector({
      random: directorRandom, opening,
      tryCue: () => {
        if (!available()) return false;
        lighting = !!(lights && directorRandom() < .24 && lights.tryCue(observerCamera));
        return lighting || presence.requestAppearance(observerCamera, observerEye, walkingNow ? false : undefined);
      },
      trySound: () => available() && memory?.trySound(observerCamera, observerEye, current),
    }) : null;
  }
  // Camera and eligibility are provided by the existing Free Play update, never a timer.
  let observerCamera, observerEye, walkingNow, disposed = false, ready = false, current = 0, lighting = false;
  if (!awaitWitness) raiseWitness(unknownStudentModel, opening);

  function resetAmbient() {
    ready = lighting = false;
    director?.noteActivity();
    memory?.cancel();
    const changed = lights?.reset();
    return Boolean(presence?.cancel() || changed);
  }
  const planeMaterial = new MeshBasicMaterial({color: 0xdddddd, side: DoubleSide});
  const plane = new Mesh(paperPlaneGeometry(), planeMaterial);
  plane.visible = false;
  actors.add(plane);
  scene.add(actors);

  const heading = new Vector3(), velocity = new Vector3(), launch = new Vector3();
  let throws = 0, bestDistance = null, lastDistance = null, physicalFlights = 0;
  const remote = new Map();
  let dance, danceElapsed = 0;

  function publish() {
    onStatus?.({throws, bestDistance, lastDistance, inFlight: plane.visible || physicalFlights > 0});
  }
  publish();

  function cancelEmote() {
    if (!dance) return false;
    dance = null;
    dancer.root.visible = false;
    return true;
  }

  function finishFlight() {
    lastDistance = Math.round(10 * Math.hypot(plane.position.x - launch.x, plane.position.z - launch.z)) / 10;
    bestDistance = Math.max(bestDistance ?? 0, lastDistance);
    plane.visible = false;
    publish();
  }
  const local = {plane, velocity, time: 0};
  function startFlight(flight, position, direction) {
    flight.plane.position.copy(position);
    flight.velocity.copy(direction).multiplyScalar(6.5);
    flight.velocity.y += .65;
    flight.plane.quaternion.setFromUnitVectors(forward, direction);
    flight.plane.visible = true;
    flight.time = 0;
  }
  function updateFlight(flight, dt) {
    const {plane, velocity} = flight;
    heading.copy(velocity).normalize();
    const speed = velocity.length();
    // Climbing spends speed, a shallow glide keeps the plane in the air longer.
    velocity.multiplyScalar(Math.max(.55, 1 - (Math.max(0, heading.y) * 1.25 + .045) * dt));
    velocity.y -= (1.9 - Math.min(.9, speed / 6.5 * .8)) * dt;
    heading.copy(velocity).normalize();
    const step = velocity.length() * dt;
    const collision = hit(plane.position, heading, step);
    if (collision) plane.position.copy(collision.point);
    else plane.position.addScaledVector(heading, step);
    plane.quaternion.setFromUnitVectors(forward, heading);
    flight.time += dt;
    return Boolean(collision || flight.time >= 5);
  }
  return {
    meetWitness(model, elapsed = 0) {
      if (!disposed && !presence && awaitWitness) raiseWitness(model, Math.max(0, opening - elapsed));
    },
    resetCorridor: resetAmbient,
    // Local QA calls the same spatial gates and real mixer, not a second
    // scripted version. The host alone admits the explicit loopback hook.
    reviewCue(kind) {
      if (kind === 'seen') return Boolean(presence?.submitted);
      if (disposed || !director || !ready || !available() || current !== intensity() || presence.root.visible || lighting || memory?.playing || !current) return false;
      if (kind === 'C' || kind === 'C-long') {
        const long = kind === 'C-long';
        return current === 1 && !(long && walkingNow) && presence.requestAppearance(observerCamera, observerEye, long, long);
      }
      const sound = kind === 'A' ? 'hush' : kind === 'B' ? 'step' : kind === 'E' ? 'after' : null;
      return Boolean(sound && memory?.trySound(observerCamera, observerEye, current, sound));
    },
    noteActivity() { director?.noteActivity(); },
    recordPhysicalPlane(distance) {
      if (distance == null) {
        throws++;
        physicalFlights++;
      } else {
        physicalFlights = Math.max(0, physicalFlights - 1);
        lastDistance = Math.round(distance * 10) / 10;
        bestDistance = Math.max(bestDistance ?? 0, lastDistance);
      }
      publish();
    },
    throwPlane(position, direction) {
      if (plane.visible) return false;
      launch.copy(position);
      startFlight(local, position, direction);
      throws++;
      publish();
      return true;
    },
    remotePlane(id, position, direction) {
      let flight = remote.get(id);
      if (!flight) {
        flight = {plane: new Mesh(plane.geometry, planeMaterial), velocity: new Vector3()};
        actors.add(flight.plane);
        remote.set(id, flight);
      }
      startFlight(flight, new Vector3().fromArray(position), new Vector3().fromArray(direction).normalize());
    },
    get ambientBusy() { return Boolean(lighting || memory?.playing || presence?.root.visible); },
    get observer() { return presence?.root; },
    get dancer() { return dancer.root.visible ? dancer.root : null; },
    startEmote(id, position, yaw) {
      if (!emoteIds.includes(id)) return false;
      dance = id;
      danceElapsed = 0;
      dancer.root.position.copy(position);
      dancer.root.rotation.y = yaw;
      dancer.root.visible = true;
      dancer.emote(id, 0);
      return true;
    },
    cancelEmote,
    update(dt, camera, eye, observationDelta = dt, observerEligible = true, walking = false, corridorBlocked = false, observerActive = true) {
      if (disposed) return false;
      let changed = plane.visible;
      if (plane.visible && updateFlight(local, dt)) finishFlight();
      for (const [id, flight] of remote) {
        if (updateFlight(flight, dt)) {
          actors.remove(flight.plane);
          remote.delete(id);
        }
        changed = true;
      }
      if (dance) {
        danceElapsed += dt;
        if (danceElapsed >= emoteDuration) cancelEmote();
        else dancer.emote(dance, danceElapsed);
        changed = true;
      }
      if (!observerActive) {
        // Hidden-frame races cannot spend opportunities or count as quiet,
        // even when the browser delivers a frame before pausing.
        return resetAmbient() || changed;
      }
      const level = intensity();
      if (level !== current) {
        if (current) changed = resetAmbient() || changed;
        if (!level) memory?.clear();
        current = level;
      }
      const interrupted = (presence?.root.visible || lighting || memory?.playing) && !available();
      if (!current || corridorBlocked || !camera || interrupted) {
        if (current) changed = resetAmbient() || changed;
        return changed;
      }
      const lightingChanged = current === 1 && lights?.update(observationDelta, camera, walking, corridorBlocked);
      if (!lightingChanged) lighting = false;
      const observerChanged = presence?.update(observationDelta, camera, eye);
      observerCamera = camera;
      observerEye = eye;
      walkingNow = walking;
      memory?.update(observationDelta, camera, walking);
      ready = Boolean(observerEligible && !plane.visible && !physicalFlights && !dance);
      const cue = director?.update(observationDelta, ready && !lighting && !memory?.playing && !presence.root.visible, current);
      return Boolean(observerChanged || cue || changed || lightingChanged);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      scene.remove(actors);
      director?.dispose();
      memory?.clear();
      lights?.reset();
      presence?.dispose();
      witness?.dispose();
      dancer.dispose?.();
      models.dispose();
      plane.geometry.dispose();
      planeMaterial.dispose();
    },
  };
}
