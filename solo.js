// Transient free-play state. Only the school geometry participates in its raycasts.
import {
  DoubleSide, BufferGeometry, Float32BufferAttribute,
  Group, Mesh, MeshBasicMaterial, Vector3,
} from 'three';
import {createStudentModels, emoteDuration, emoteIds} from './student.js';

const down = new Vector3(0, -1, 0);
const forward = new Vector3(0, 0, -1);
const botCount = 7;
const botHeight = 1.55;
const walkingSpeed = 0.85;
const patrolRadius = 2.4;
const turnAngle = Math.PI * (3 - Math.sqrt(5));

function paperPlaneGeometry() {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([
    0, 0, -0.18, -0.14, 0.01, 0.13, 0, -0.04, 0.09,
    0, 0, -0.18, 0, -0.04, 0.09, 0.14, 0.01, 0.13,
  ], 3));
  return geometry;
}

export function createSoloSession({scene, views, entry, hit, onStatus}) {
  const actors = new Group();
  const models = createStudentModels();
  const dancer = models.create();
  dancer.root.visible = false;
  actors.add(dancer.root);
  const planeMaterial = new MeshBasicMaterial({color: 0xdddddd, side: DoubleSide});
  const plane = new Mesh(paperPlaneGeometry(), planeMaterial);
  plane.visible = false;
  actors.add(plane);

  const bots = [];
  const probe = new Vector3(), heading = new Vector3(), next = new Vector3();
  const velocity = new Vector3(), launch = new Vector3();
  const anchors = [...views].sort((a, b) => Number(b.id === entry) - Number(a.id === entry));
  let throws = 0, bestDistance = null, lastDistance = null, flightTime = 0;

  function publish() {
    onStatus?.({bots: bots.length, throws, bestDistance, lastDistance, inFlight: plane.visible});
  }
  function walkTarget(from, angle, distance, target) {
    heading.set(Math.sin(angle), 0, Math.cos(angle));
    for (const height of [0.35, botHeight - 0.05]) {
      probe.copy(from);
      probe.y += height;
      if (hit(probe, heading, distance + 0.2)) return false;
    }
    probe.copy(from).addScaledVector(heading, distance);
    probe.y += 0.22;
    const floor = hit(probe, down, 0.45);
    if (!floor || bots.some(bot => bot.mesh.position.distanceToSquared(floor.point) < 0.14)) return false;
    target.copy(floor.point);
    return true;
  }
  for (let i = 0; i < botCount && anchors.length; i++) {
    const view = anchors[i % anchors.length];
    const floor = hit(probe.fromArray(view.position), down, 2.5);
    if (!floor) continue;
    const rig = models.create(i);
    const mesh = rig.root;
    let found = false;
    for (let attempt = 0; attempt < 8 && !found; attempt++) {
      found = walkTarget(floor.point, (i + attempt) * turnAngle, 1.15, mesh.position);
    }
    if (!found) continue;
    actors.add(mesh);
    bots.push({mesh, rig, stepDistance: 0, home: mesh.position.clone(), target: mesh.position.clone(), angle: i * turnAngle, wait: i * 0.18});
  }
  scene.add(actors);
  publish();

  let dance, danceElapsed = 0;

  function cancelEmote() {
    if (!dance) return false;
    dance = null;
    dancer.root.visible = false;
    for (const bot of bots) {
      if (bot.dancing) bot.rig.walk(0, 0, bot.mesh.rotation.y);
      bot.dancing = false;
    }
    return true;
  }

  function updateBot(bot, dt, onBotStep) {
    const position = bot.mesh.position;
    const distance = position.distanceTo(bot.target);
    if (distance > 0.001) {
      const step = Math.min(distance, walkingSpeed * dt);
      const angle = Math.atan2(position.x - bot.target.x, position.z - bot.target.z);
      position.lerp(bot.target, step / distance);
      bot.rig.walk(dt, step, angle);
      bot.stepDistance += step;
      if (bot.stepDistance >= 0.52) {
        bot.stepDistance -= 0.52;
        onBotStep?.(position);
      }
      return true;
    }
    bot.rig.walk(dt, 0, bot.mesh.rotation.y);
    bot.wait -= dt;
    if (bot.wait > 0) return false;
    bot.wait = 0.35;
    bot.angle += turnAngle * 0.26;
    if (position.distanceToSquared(bot.home) > patrolRadius * patrolRadius) {
      bot.angle = Math.atan2(bot.home.x - position.x, bot.home.z - position.z);
    }
    if (!walkTarget(position, bot.angle, 0.5, next)) {
      bot.angle += turnAngle;
      return false;
    }
    bot.target.copy(next);
    return false;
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
      cancelEmote();
      dance = id;
      danceElapsed = 0;
      dancer.root.position.copy(position);
      dancer.root.rotation.y = yaw;
      dancer.root.visible = true;
      dancer.emote(id, 0);
      for (const bot of bots) {
        bot.dancing = bot.mesh.position.distanceToSquared(position) < 49;
      }
      return true;
    },
    cancelEmote,
    update(dt, onBotStep) {
      let changed = plane.visible;
      if (plane.visible) updateFlight(dt);
      if (dance) {
        danceElapsed += dt;
        if (danceElapsed >= emoteDuration) cancelEmote();
        else dancer.emote(dance, danceElapsed);
        changed = true;
      }
      for (const bot of bots) {
        if (bot.dancing) bot.rig.emote(dance, danceElapsed);
        else if (updateBot(bot, dt, onBotStep)) changed = true;
      }
      return changed;
    },
    dispose() {
      scene.remove(actors);
      models.dispose();
      plane.geometry.dispose();
      planeMaterial.dispose();
    },
  };
}
