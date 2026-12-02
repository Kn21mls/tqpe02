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
  dancer.root.scale.setScalar(1.06);
  dancer.root.visible = false;
  actors.add(dancer.root);
  const planeMaterial = new MeshBasicMaterial({color: 0xdddddd, side: DoubleSide});
  const plane = new Mesh(paperPlaneGeometry(), planeMaterial);
  plane.visible = false;
  actors.add(plane);

  const bots = [];
  const probe = new Vector3(), heading = new Vector3(), next = new Vector3();
  const velocity = new Vector3(), launch = new Vector3();
  const sight = new Vector3(), head = new Vector3(), aim = new Vector3(), hand = new Vector3();
  let botFlight = false, challenger = null, challengeDelay = 0, botDistance = null;
  let lastLookCheck = 0, elapsed = 0;
  let playerPosition;
  const anchors = [...views].sort((a, b) => Number(b.id === entry) - Number(a.id === entry));
  let throws = 0, bestDistance = null, lastDistance = null, flightTime = 0;

  function publish() {
    onStatus?.({
      bots: bots.length, throws, bestDistance, lastDistance, inFlight: plane.visible,
      ...(challenger || botFlight || botDistance != null ? {challenger: Boolean(challenger || botFlight), botDistance} : {})
    });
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
  function canSee(bot, point, radius) {
    head.copy(bot.mesh.position).y += 1.36;
    sight.subVectors(point, head);
    const distance = sight.length();
    return distance <= radius && distance > 0.15 && !hit(head, sight.divideScalar(distance), distance - 0.1);
  }
  function nearestBot(point, radius) {
    let nearest, best = radius ** 2;
    for (const bot of bots) {
      const distance = bot.mesh.position.distanceToSquared(point);
      if (distance < best && canSee(bot, point, radius)) {
        best = distance;
        nearest = bot;
      }
    }
    return nearest;
  }
  function faceAngle(position, target) {
    return Math.atan2(position.x - target.x, position.z - target.z);
  }
  for (let i = 0; i < botCount && anchors.length; i++) {
    const view = anchors[(i < 3 ? 0 : i - 2) % anchors.length];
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
    bots.push({mesh, rig, stepDistance: 0, home: mesh.position.clone(), target: mesh.position.clone(), angle: i * turnAngle, wait: i * 0.18, greetAt: 1 + i * .38, role: i % 3, reactionAt: Infinity});
  }
  scene.add(actors);
  publish();

  let dance, danceElapsed = 0;

  function cancelEmote() {
    if (!dance) return false;
    dance = null;
    dancer.root.visible = false;
    for (const bot of bots) {
      bot.reactionAt = Infinity;
    }
    return true;
  }

  function updateBot(bot, dt, onBotStep) {
    const position = bot.mesh.position;
    if (bot.greetingUntil > elapsed) {
      if (playerPosition) bot.rig.walk(dt, 0, faceAngle(position, playerPosition));
      bot.rig.emote('wave', elapsed - bot.greetingUntil + 1.3);
      return true;
    }
    if (playerPosition && bot.noticesPlayer && elapsed >= bot.greetAt &&
        position.distanceToSquared(playerPosition) < 6.25) {
      bot.greetAt = elapsed + 14 + bot.role * 3;
      if (bot.role === 0) {
        bot.greetingUntil = elapsed + 1.3;
        return true;
      }
    }
    const distance = position.distanceTo(bot.target);
    if (distance > 0.001) {
      const step = Math.min(distance, walkingSpeed * dt);
      const angle = faceAngle(position, bot.target);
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
    if (bot.wait > 0) {
      if (bot.role === 1 && bot.neighbour) {
        aim.copy(bot.neighbour.mesh.position).y += 1.4;
        bot.rig.lookAt(aim, dt);
        return true;
      }
      return false;
    }
    bot.wait = .35 + bot.role * .32;
    bot.angle += turnAngle * 0.26;
    if (position.distanceToSquared(bot.home) > patrolRadius * patrolRadius) {
      bot.angle = Math.atan2(bot.home.x - position.x, bot.home.z - position.z);
    }
    // Leave space for the player when choosing the next part of a patrol.
    if (playerPosition && position.distanceToSquared(playerPosition) < 2.25) {
      bot.angle = faceAngle(position, playerPosition) + .5;
    }
    if (!walkTarget(position, bot.angle, .65 + .22 * bot.role, next)) {
      bot.angle += turnAngle;
      return false;
    }
    bot.target.copy(next);
    return false;
  }
  function finishFlight() {
    const distance = Math.round(10 * Math.hypot(plane.position.x - launch.x, plane.position.z - launch.z)) / 10;
    if (botFlight) botDistance = distance;
    else {
      lastDistance = distance;
      bestDistance = Math.max(bestDistance ?? 0, distance);
      if (playerPosition && distance >= 1 && elapsed >= challengeDelay) {
        challenger = nearestBot(launch, 6);
        if (challenger) challengeDelay = elapsed + 1.1;
      }
    }
    plane.visible = false;
    botFlight = false;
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
  function beginFlight(position, direction, speed) {
    launch.copy(position);
    plane.position.copy(position);
    velocity.copy(direction).multiplyScalar(speed);
    velocity.y += 0.65;
    plane.quaternion.setFromUnitVectors(forward, direction);
    flightTime = 0;
    plane.visible = true;
    publish();
  }

  function attemptChallenge() {
    const bot = challenger;
    challenger = null;
    challengeDelay = elapsed + 4;
    if (!playerPosition || bot.mesh.position.distanceToSquared(playerPosition) > 100) {
      publish();
      return;
    }
    hand.copy(bot.mesh.position).y += 1.24;
    let longest = 0;
    for (const offset of [0, -.5, .5, -1.1, 1.1, Math.PI]) {
      const angle = bot.mesh.rotation.y + offset;
      heading.set(-Math.sin(angle), .08, -Math.cos(angle)).normalize();
      const length = hit(hand, heading, 8)?.distance ?? 8;
      if (length <= longest) continue;
      longest = length;
      aim.copy(heading);
    }
    if (longest < 1.5) {
      publish();
      return;
    }
    bot.mesh.rotation.y = faceAngle(bot.mesh.position, sight.copy(bot.mesh.position).add(aim));
    bot.throwUntil = elapsed + .55;
    botFlight = true;
    beginFlight(hand, aim, 5.7 + bot.role * .65);
  }

  return {
    throwPlane(position, direction) {
      if (plane.visible) return;
      challenger = null;
      botDistance = null;
      throws++;
      beginFlight(position, direction, 6.5);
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
      const respondent = nearestBot(hand.copy(position).addScaledVector(down, -1.24), 7);
      if (respondent) respondent.reactionAt = elapsed + .65 + .23 * respondent.role;
      return true;
    },
    cancelEmote,
    update(dt, onBotStep, player) {
      playerPosition = player;
      elapsed += dt;
      let changed = plane.visible;
      if (plane.visible) updateFlight(dt);
      if (challenger && elapsed >= challengeDelay && !plane.visible) {
        attemptChallenge();
        changed = true;
      }
      if (dance) {
        danceElapsed += dt;
        if (danceElapsed >= emoteDuration) cancelEmote();
        else dancer.emote(dance, danceElapsed);
        changed = true;
      }
      const checkSight = elapsed >= lastLookCheck + .20;
      if (checkSight) lastLookCheck = elapsed;
      for (const bot of bots) {
        if (checkSight) {
          bot.noticesPlayer = Boolean(player && canSee(bot, player, 5));
          bot.noticesPlane = plane.visible && canSee(bot, plane.position, 8);
          if (bot.role === 1) {
            bot.neighbour = bots.find(other => other !== bot && other.mesh.position.distanceToSquared(bot.mesh.position) < 5);
          }
        }
        if (dance && elapsed >= bot.reactionAt) {
          if (player) bot.rig.walk(dt, 0, faceAngle(bot.mesh.position, player));
          bot.rig.emote(dance, elapsed - bot.reactionAt);
          changed = true;
        } else if (bot.throwUntil > elapsed) {
          bot.rig.emote('plane-toss', elapsed - bot.throwUntil + .55);
          changed = true;
        } else {
          if (updateBot(bot, dt, onBotStep)) changed = true;
          if (bot.noticesPlane && plane.visible) {
            bot.rig.lookAt(plane.position, dt);
            changed = true;
          } else if (bot.noticesPlayer && player) {
            bot.rig.lookAt(player, dt);
            changed = true;
          }
        }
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
