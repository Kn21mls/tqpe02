import {Frustum, Matrix4, MeshStandardMaterial, Sphere, Vector3} from 'three';
import {lightSchoolMaterial} from './school-field.js';

const down = new Vector3(0, -1, 0);
const up = new Vector3(0, 1, 0);
const distances = [5.4, 7.2, 4.3];
const edgeOffsets = [.82, .96, 1.06];
const longSight = [10.4, 8, 13.2];
const insideEdge = [.79, .89, .72];
const moveAngles = [Math.PI / 2, -Math.PI / 2, 0];
const withdrawal = 1.26, exitSpeed = 1.68;
export const detectionTime = .2;

export function createUnknownStudent(parent, rig, hit, {random = Math.random, onStep, onRecognized, directed = false, confirmDraw = false, authored = false, now = () => performance.now()} = {}) {
  const figure = rig.root;
  // The authored noir textures carry the face, fabric, crest and silk tie.
  // Keep the legacy dark materials only when the optional model can't load.
  const shadow = authored ? null : new MeshStandardMaterial({color:0x10151d,roughness:1});
  const collar = authored ? null : new MeshStandardMaterial({color:0x3e4443,roughness:1});
  if (shadow) lightSchoolMaterial(shadow);
  if (collar) lightSchoolMaterial(collar);
  let submitted = false, firstDrawAt = null;
  let floorMesh, floorParent;
  figure.traverse(part => {
    if (part.isMesh) {
      if (shadow) part.material = part.material.name === 'shirt' ? collar : shadow;
      const visibleMaterials = new Set([part.material].flat());
      if (confirmDraw) {
        const after = part.onAfterRender;
        part.onAfterRender = function(...args) {
          after.apply(this, args);
          // A placement request is not a rendered sighting. Ignore depth passes.
          if (!submitted && figure.visible && visibleMaterials.has(args[4])) {
            submitted = true;
            firstDrawAt = now();
          }
        };
      }
    }
    if (part.isBone && part.userData.name === 'head') part.rotation.z -= .092;
  });
  figure.visible = false;
  parent.add(figure);

  const gaze = new Vector3(), probe = new Vector3(), target = new Vector3();
  const screen = new Vector3(), direction = new Vector3(), floorPoint = new Vector3();
  const lastSpot = new Vector3(), lastHead = new Vector3(), lastGaze = new Vector3();
  const stepOrigin = new Vector3(), stepDirection = new Vector3();
  const lateral = new Vector3(), offsetFoot = new Vector3(), retreat = new Vector3();
  const view = new Frustum(), viewProjection = new Matrix4(), bounds = new Sphere(new Vector3(), 1.06);
  let nextMaskAt = 0, recognizedOnce = false, waiting = false, extended = false;
  let moveAt = Infinity, exposure = 0, queuedAt = 0;
  let time = 0, eligibleAt = directed ? 0 : 24 + random() * 21, sampleAt = 0;
  let expiry = 0, seenFor = 0, unseenFor = 0, wasSeen = false, relocated = false;
  let sampled = false, wasMoving = false, appeared = false, steps = 0, stepAt = 0;

  function project(camera, point) {
    screen.copy(point).project(camera);
    return screen.z >= -1 && screen.z <= 1;
  }

  function visibleFrom(camera, point) {
    direction.subVectors(point, camera.position);
    const distance = direction.length();
    return distance > .1 && !hit(camera.position, direction.divideScalar(distance), distance - .04);
  }

  function floorReady() {
    if (floorMesh?.parent !== floorParent || floorMesh?.material?.visible === false) return false;
    for (let node = floorMesh; node; node = node.parent) if (node.visible === false) return false;
    return true;
  }

  function floorAt(x, z, fromY, feetY) {
    const floor = hit(probe.set(x, fromY, z), down, fromY - feetY + .65);
    if (!floor || Math.abs(floor.point.y - feetY) > .45) return false;
    if (directed) {
      floorMesh = floor.object;
      floorParent = floorMesh?.parent;
      if (!floorReady()) return false;
    }
    floorPoint.copy(floor.point);
    probe.copy(floorPoint).y += .07;
    return !hit(probe, up, 1.58);
  }

  function byOpening(angle) {
    probe.copy(floorPoint).y += .9;
    direction.set(Math.cos(angle), 0, -Math.sin(angle));
    return Boolean(hit(probe, direction, .95) || hit(probe, direction.negate(), .95));
  }

  // Require a visible head AND torso, two feet on the same landing and
  // usable shoulder room. Only run these probes on a rare, eligible roll.
  function framed(camera, angle) {
    target.copy(floorPoint).y += 1.47;
    if (!project(camera, target) || Math.abs(screen.x) > .93 || Math.abs(screen.y) > .83 ||
        !visibleFrom(camera, target)) return false;
    const top = screen.y;
    target.y -= .62;
    if (!project(camera, target) || Math.abs(screen.x) > .94 || Math.abs(screen.y) > .88 ||
        !visibleFrom(camera, target)) return false;
    if (!project(camera, floorPoint) || top - screen.y < .10 || top - screen.y > .56 || screen.y < -.97) return false;
    lateral.set(Math.cos(angle), 0, -Math.sin(angle));
    for (const side of [1, -1]) {
      offsetFoot.copy(floorPoint).addScaledVector(lateral, .155 * side).y += .23;
      const support = hit(offsetFoot, down, .31);
      if (!support || Math.abs(support.point.y - floorPoint.y) > .075) return false;
      offsetFoot.copy(support.point).y += .04;
      if (hit(offsetFoot, up, 1.62) || hit(target, direction.copy(lateral).multiplyScalar(side), .31)) return false;
    }
    return true;
  }

  // A desk edge across the chest isn't a convincing exit. Test a whole
  // stride envelope behind one opaque surface, including the trailing foot.
  function maskedExit(camera, position) {
    let mask;
    for (const dx of [-.52, .52, 0]) {
      for (const y of [1.4, .08, .45, .92, 1.68]) {
        target.copy(position).addScaledVector(stepDirection, dx).y += y;
        const distance = direction.subVectors(target, camera.position).length();
        if (distance <= .36) return false;
        const block = hit(camera.position, direction.divideScalar(distance), distance - .36);
        if (!block?.object || mask && mask !== block.object) return false;
        mask = block.object;
        const material = Array.isArray(mask.material) ? mask.material[block.face?.materialIndex] : mask.material;
        if (!material || material.transparent || material.visible === false ||
            material.opacity < .98 || material.alphaTest > 0 || material.transmission > 0) return false;
        for (let node = mask; node; node = node.parent) if (node.visible === false) return false;
      }
    }
    return true;
  }

  function strideClear(from, distance) {
    for (const y of [.18, .82, 1.44]) {
      if (hit(stepOrigin.copy(from).addScaledVector(up, y), stepDirection, distance + .31)) return false;
    }
    return true;
  }

  function reserveStride(camera) {
    const from = figure.position;
    retreat.copy(from).addScaledVector(stepDirection, withdrawal);
    if (!maskedExit(camera, retreat) || !strideClear(from, withdrawal)) return false;
    return [.25, .5, .75, 1].every(progress => {
      offsetFoot.copy(from).addScaledVector(stepDirection, withdrawal * progress).y += .23;
      const support = hit(offsetFoot, down, .3);
      return support && Math.abs(support.point.y - from.y) < .06;
    });
  }

  // Even a short glance needs a way out. Check the likely failure (no
  // opaque edge) before paying for all the body and foot placement rays.
  function planExit(camera) {
    stepDirection.subVectors(figure.position, camera.position).setY(0).normalize().applyAxisAngle(up, Math.PI / 2);
    if (reserveStride(camera)) return true;
    stepDirection.negate();
    return reserveStride(camera);
  }

  function findSpot(camera, eye) {
    const forward = Math.atan2(gaze.x, gaze.z);
    const field = Math.tan(camera.getEffectiveFOV() * Math.PI / 360) * camera.aspect;
    const side = random() < .5 ? -1 : 1;
    let best = -Infinity;
    if (directed && Math.abs(gaze.y) > .7) return false;
    for (const length of directed ? longSight : distances) {
      for (const offset of directed ? insideEdge : edgeOffsets) {
        for (const sign of [side, -side]) {
          const angle = forward + Math.atan(field * offset) * sign;
          const x = camera.position.x + Math.sin(angle) * length;
          const z = camera.position.z + Math.cos(angle) * length;
          if (!floorAt(x, z, camera.position.y + .18, camera.position.y - eye)) continue;
          if (appeared && floorPoint.distanceToSquared(lastSpot) < 2.6 ** 2) continue;
          target.copy(floorPoint).y += 1.28;
          if (!project(camera, target) || Math.abs(screen.x) < .70 || Math.abs(screen.x) > 1.09 || Math.abs(screen.y) > .8 ||
              !visibleFrom(camera, target)) continue;
          if (directed) {
            figure.position.copy(floorPoint);
            if (planExit(camera) && framed(camera, angle)) return true;
            continue;
          }
          const score = (byOpening(angle) ? 1 : 0) - Math.abs(Math.abs(screen.x) - .88) + random() * .22;
          if (score <= best) continue;
          best = score;
          figure.position.copy(floorPoint);
        }
      }
    }
    return Number.isFinite(best);
  }

  function moveOutOfSight(camera) {
    const from = figure.position;
    const away = Math.atan2(from.x - camera.position.x, from.z - camera.position.z);
    for (const offset of moveAngles) {
      const angle = away + offset;
      const x = from.x + Math.sin(angle) * 1.45;
      const z = from.z + Math.cos(angle) * 1.45;
      if (!floorAt(x, z, from.y + .65, from.y) || Math.abs(floorPoint.y - from.y) > .22) continue;
      target.copy(floorPoint).y += 1.28;
      if (project(camera, target) && Math.abs(screen.x) < 1.16 && Math.abs(screen.y) < 1.16 && visibleFrom(camera, target)) continue;
      stepDirection.subVectors(floorPoint, from);
      const distance = stepDirection.length();
      stepDirection.divideScalar(distance);
      stepOrigin.copy(from).y += .86;
      if (hit(stepOrigin, stepDirection, distance + .12)) continue;
      from.copy(floorPoint);
      facePlayer(camera);
      return true;
    }
    return false;
  }

  function facePlayer(camera) {
    figure.rotation.y = Math.atan2(figure.position.x - camera.position.x, figure.position.z - camera.position.z);
  }

  function appear(camera, eye, longLook = appeared && random() < .55, requireExit = false) {
    if (!camera || figure.visible || (requireExit && !directed)) return false;
    if (directed && !rig.update && !rig.walk) return false;
    camera.getWorldDirection(gaze);
    if (!findSpot(camera, eye)) return false;
    lastSpot.copy(figure.position);
    appeared = true;
    submitted = !confirmDraw;
    firstDrawAt = null;
    exposure = 0;
    queuedAt = time;
    if (directed) {
      moveAt = longLook ? .96 + .20 * random() : .34 + .16 * random();
      nextMaskAt = 0;
      recognizedOnce = waiting = extended = false;
      animate(.4, 0);
    } else expiry = time + 6.5 + random() * 3.5;
    seenFor = unseenFor = steps = 0;
    relocated = wasSeen = false;
    facePlayer(camera);
    figure.visible = true;
    return true;
  }

  function cancel() {
    const visible = figure.visible;
    figure.visible = false;
    submitted = false;
    floorMesh = floorParent = undefined;
    steps = 0;
    return visible;
  }

  function animate(dt, speed) {
    if (rig.update) rig.update(dt, {speed});
    else rig.walk(dt, dt * speed, figure.rotation.y);
  }

  function observe(dt, camera, hasView) {
    if (!floorReady() || figure.position.distanceToSquared(camera.position) < 5 ** 2 ||
        !submitted && time - queuedAt > .25) return cancel();
    // A chest ray is not a silhouette: a sleeve or shoe can remain in view.
    if (!hasView) {
      bounds.center.copy(figure.position).y += .84;
      view.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      if (!view.intersectsSphere(bounds)) return cancel();
    }
    // Check the actual camera, not the original sightline. A sidestep or
    // moving door can invalidate the exit; don't disappear in open view.
    if (!hasView && time >= nextMaskAt) {
      nextMaskAt = time + .12;
      if (maskedExit(camera, figure.position)) return cancel();
    }
    // Count exposure from the first real material draw, not shader warm-up.
    if (!submitted) return false;
    if (firstDrawAt !== null) {
      exposure += Math.min(dt, Math.max(0, now() - firstDrawAt) / 1000);
      firstDrawAt = null;
    } else exposure += dt;
    if (!recognizedOnce && seenFor + 1e-9 >= detectionTime) {
      recognizedOnce = true;
      onRecognized?.(screen.y * .5 + .5);
      moveAt = Math.min(moveAt, exposure + .14);
    }
    if (exposure < moveAt - .14) return false;
    const turn = Math.atan2(-stepDirection.x, -stepDirection.z) - figure.rotation.y;
    figure.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 17));
    if (exposure < moveAt) return true;
    const left = figure.position.distanceTo(retreat);
    // If the player has sidestepped the edge, allow one more fully
    // supported stride. Never chase them or retrace the hall indefinitely.
    if (left < .001 && !extended) {
      if (maskedExit(camera, figure.position)) return cancel();
      extended = true;
      if (reserveStride(camera)) return true;
      retreat.copy(figure.position);
    }
    if (left < .001 || !strideClear(figure.position, left)) {
      if (waiting) return false;
      waiting = true;
      animate(.25, 0);
      return true;
    }
    waiting = false;
    const delta = Math.min(dt, 1 / 15);
    const step = Math.min(left, delta * exitSpeed);
    figure.position.addScaledVector(stepDirection, step);
    animate(delta, exitSpeed);
    return true;
  }

  return {
    root: figure,
    cancel,
    get submitted() { return figure.visible && submitted; },
    requestAppearance: appear,
    update(dt, camera, eye) {
      if (!camera) return false;
      time += dt;
      camera.getWorldDirection(gaze);
      if (figure.visible) {
        target.copy(figure.position).y += 1.28;
        const projected = project(camera, target);
        const hasView = projected && Math.abs(screen.x) < 1.15 && Math.abs(screen.y) < 1.12 && visibleFrom(camera, target);
        const direct = hasView && (!directed || submitted) && Math.abs(screen.x) < .31 && Math.abs(screen.y) < .48;
        seenFor = direct && wasSeen ? seenFor + dt : 0;
        wasSeen = direct;
        if (directed) return observe(dt, camera, hasView);
        unseenFor = hasView ? 0 : unseenFor + dt;
        const recognized = seenFor + 1e-9 >= detectionTime;
        if (recognized || (time >= expiry && (!hasView || time >= expiry + 4))) {
          figure.visible = false;
          eligibleAt = time + 55 + random() * 55;
          // Pass only the affected tape line. Never hint at an unseen exit or relocation.
          if (recognized) onRecognized?.(screen.y * .5 + .5);
          return true;
        }
        if (!hasView && unseenFor >= .85 && !relocated) {
          relocated = true;
          if (random() < .28 && moveOutOfSight(camera)) {
            steps = random() < .36 ? 2 : 0;
            stepAt = time + .35;
            return true;
          }
        }
        if (steps && time >= stepAt) {
          if (!hasView) onStep?.(figure.position);
          steps--;
          stepAt = time + .48;
        }
        return false;
      }
      if (directed || time < sampleAt) return false;
      sampleAt = time + .38;
      const moving = sampled && lastHead.distanceToSquared(camera.position) > .36 ** 2;
      const turning = sampled && lastGaze.dot(gaze) < .975;
      const cameToRest = wasMoving && !moving;
      sampled = true;
      lastHead.copy(camera.position);
      lastGaze.copy(gaze);
      wasMoving = moving;
      const chance = turning || cameToRest ? .24 : moving ? .10 : .035;
      if (time < eligibleAt || random() >= chance) return false;
      eligibleAt = time + 3.5;
      return appear(camera, eye);
    },
    dispose() { cancel(); figure.removeFromParent(); shadow?.dispose(); collar?.dispose(); }
  };
}
