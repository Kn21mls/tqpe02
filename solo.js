// Transient free-play state. Only the school geometry participates in its raycasts.
import {
  CapsuleGeometry, DoubleSide, BufferGeometry, Float32BufferAttribute,
  Group, Mesh, MeshBasicMaterial, Vector3,
} from 'three';

const down = new Vector3(0, -1, 0);
const forward = new Vector3(0, 0, -1);
const botCount = 7;
const botHeight = 1.4;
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
  const body = new CapsuleGeometry(0.18, botHeight - 0.36, 3, 6);
  body.translate(0, botHeight / 2, 0);
  const botMaterial = new MeshBasicMaterial({color: 0x777777});
  const planeMaterial = new MeshBasicMaterial({color: 0xdddddd, side: DoubleSide});
  const plane = new Mesh(paperPlaneGeometry(), planeMaterial);
  plane.visible = false;
  actors.add(plane);

  const bots = [];
  const probe = new Vector3(), heading = new Vector3(), next = new Vector3();
  const velocity = new Vector3(), launch = new Vector3();
  const anchors = [...views].sort((a, b) => Number(b.name === entry) - Number(a.name === entry));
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
    const mesh = new Mesh(body, botMaterial);
    let found = false;
    for (let attempt = 0; attempt < 8 && !found; attempt++) {
      found = walkTarget(floor.point, (i + attempt) * turnAngle, 1.15, mesh.position);
    }
    if (!found) continue;
    actors.add(mesh);
    bots.push({mesh, home: mesh.position.clone(), target: mesh.position.clone(), angle: i * turnAngle, wait: i * 0.18});
  }
  scene.add(actors);
  publish();

  function updateBot(bot, dt) {
    const position = bot.mesh.position;
    const distance = position.distanceTo(bot.target);
    if (distance > 0.001) {
      position.lerp(bot.target, Math.min(1, walkingSpeed * dt / distance));
      return true;
    }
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
    update(dt) {
      let changed = plane.visible;
      if (plane.visible) updateFlight(dt);
      for (const bot of bots) {
        if (updateBot(bot, dt)) changed = true;
      }
      return changed;
    },
    dispose() {
      scene.remove(actors);
      body.dispose();
      botMaterial.dispose();
      plane.geometry.dispose();
      planeMaterial.dispose();
    },
  };
}
