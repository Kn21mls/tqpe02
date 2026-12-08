import {
  DoubleSide, BufferGeometry, Float32BufferAttribute,
  Group, Mesh, MeshBasicMaterial, Vector3,
} from 'three';
import {createStudentModels, emoteDuration, emoteIds} from './student.js';
import {createUnknownStudent} from './unknown-student.js';

const forward = new Vector3(0, 0, -1);

function paperPlaneGeometry() {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([
    0, 0, -0.18, -0.14, 0.01, 0.13, 0, -0.04, 0.09,
    0, 0, -0.18, 0, -0.04, 0.09, 0.14, 0.01, 0.13,
  ], 3));
  return geometry;
}

export function createSoloSession({scene, hit, onStatus}) {
  const actors = new Group();
  const models = createStudentModels();
  const dancer = models.create();
  dancer.root.scale.setScalar(1.06);
  dancer.root.visible = false;
  actors.add(dancer.root);
  const presence = createUnknownStudent(actors, models.create(), hit);
  const planeMaterial = new MeshBasicMaterial({color: 0xdddddd, side: DoubleSide});
  const plane = new Mesh(paperPlaneGeometry(), planeMaterial);
  plane.visible = false;
  actors.add(plane);
  scene.add(actors);

  const heading = new Vector3(), velocity = new Vector3(), launch = new Vector3();
  let throws = 0, bestDistance = null, lastDistance = null;
  const remote = new Map();
  let dance, danceElapsed = 0;

  function publish() {
    onStatus?.({throws, bestDistance, lastDistance, inFlight: plane.visible});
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
    update(dt, camera, eye, onStep) {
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
      return presence.update(dt, camera, eye, onStep) || changed;
    },
    dispose() {
      scene.remove(actors);
      presence.dispose();
      models.dispose();
      plane.geometry.dispose();
      planeMaterial.dispose();
    },
  };
}
