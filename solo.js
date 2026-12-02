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
  let throws = 0, bestDistance = null, lastDistance = null, flightTime = 0;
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
  function updateFlight(dt) {
    velocity.y -= 1.8 * dt;
    heading.copy(velocity).normalize();
    const step = velocity.length() * dt;
    const collision = hit(plane.position, heading, step);
    if (collision) {
      plane.position.copy(collision.point);
      finishFlight();
      return;
    }
    plane.position.addScaledVector(heading, step);
    plane.quaternion.setFromUnitVectors(forward, heading);
    flightTime += dt;
    if (flightTime >= 5) finishFlight();
  }
  return {
    throwPlane(position, direction) {
      if (plane.visible) return;
      launch.copy(position);
      plane.position.copy(position);
      velocity.copy(direction).multiplyScalar(6.5);
      velocity.y += 0.65;
      plane.quaternion.setFromUnitVectors(forward, direction);
      flightTime = 0;
      throws++;
      plane.visible = true;
      publish();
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
      if (plane.visible) updateFlight(dt);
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
