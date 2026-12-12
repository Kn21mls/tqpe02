import {MeshStandardMaterial, Vector3} from 'three';
import {lightSchoolMaterial} from './school-field.js';

const down = new Vector3(0, -1, 0);
const up = new Vector3(0, 1, 0);
const distances = [5.4, 7.2, 4.3];
const edgeOffsets = [.82, .96, 1.06];
const moveAngles = [Math.PI / 2, -Math.PI / 2, 0];
export const detectionTime = .2;

export function createUnknownStudent(parent, rig, hit, {random = Math.random, onStep, onRecognized, directed = false} = {}) {
  const figure = rig.root;
  // The same pupil silhouette catches the corridor lamps. Keep the face
  // unreadable and let only the shirt collar return a little more light.
  const shadow = new MeshStandardMaterial({color:0x10151d,roughness:1});
  const collar = new MeshStandardMaterial({color:0x3e4443,roughness:1});
  lightSchoolMaterial(shadow);
  lightSchoolMaterial(collar);
  figure.traverse(part => {
    if (part.isMesh) part.material = part.material.name === 'shirt' ? collar : shadow;
    if (part.isBone && part.userData.name === 'head') part.rotation.z -= .092;
  });
  figure.visible = false;
  parent.add(figure);

  const gaze = new Vector3(), probe = new Vector3(), target = new Vector3();
  const screen = new Vector3(), direction = new Vector3(), floorPoint = new Vector3();
  const lastSpot = new Vector3(), lastHead = new Vector3(), lastGaze = new Vector3();
  const stepOrigin = new Vector3(), stepDirection = new Vector3();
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

  function floorAt(x, z, fromY, feetY) {
    const floor = hit(probe.set(x, fromY, z), down, fromY - feetY + .65);
    if (!floor || Math.abs(floor.point.y - feetY) > .45) return false;
    floorPoint.copy(floor.point);
    probe.copy(floorPoint).y += .07;
    return !hit(probe, up, 1.58);
  }

  function byOpening(angle) {
    probe.copy(floorPoint).y += .9;
    direction.set(Math.cos(angle), 0, -Math.sin(angle));
    return Boolean(hit(probe, direction, .95) || hit(probe, direction.negate(), .95));
  }

  function findSpot(camera, eye) {
    const forward = Math.atan2(gaze.x, gaze.z);
    const field = Math.tan(camera.getEffectiveFOV() * Math.PI / 360) * camera.aspect;
    const side = random() < .5 ? -1 : 1;
    let best = -Infinity;
    for (const length of distances) {
      for (const offset of edgeOffsets) {
        for (const sign of [side, -side]) {
          const angle = forward + Math.atan(field * offset) * sign;
          const x = camera.position.x + Math.sin(angle) * length;
          const z = camera.position.z + Math.cos(angle) * length;
          if (!floorAt(x, z, camera.position.y + .18, camera.position.y - eye)) continue;
          if (appeared && floorPoint.distanceToSquared(lastSpot) < 2.6 ** 2) continue;
          target.copy(floorPoint).y += 1.28;
          if (!project(camera, target) || Math.abs(screen.x) < .70 || Math.abs(screen.x) > 1.09 || Math.abs(screen.y) > .8 ||
              !visibleFrom(camera, target)) continue;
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

  function appear(camera, eye) {
    if (!camera || figure.visible) return false;
    camera.getWorldDirection(gaze);
    if (!findSpot(camera, eye)) return false;
    lastSpot.copy(figure.position);
    appeared = true;
    expiry = time + 6.5 + random() * 3.5;
    seenFor = unseenFor = steps = 0;
    relocated = wasSeen = false;
    facePlayer(camera);
    figure.visible = true;
    return true;
  }

  return {
    root: figure,
    requestAppearance: appear,
    update(dt, camera, eye) {
      if (!camera) return false;
      time += dt;
      camera.getWorldDirection(gaze);
      if (figure.visible) {
        target.copy(figure.position).y += 1.28;
        const projected = project(camera, target);
        const hasView = projected && Math.abs(screen.x) < 1.15 && Math.abs(screen.y) < 1.12 && visibleFrom(camera, target);
        const direct = hasView && Math.abs(screen.x) < .31 && Math.abs(screen.y) < .48;
        seenFor = direct && wasSeen ? seenFor + dt : 0;
        wasSeen = direct;
        unseenFor = hasView ? 0 : unseenFor + dt;
        const recognized = seenFor + 1e-9 >= detectionTime;
        if (recognized || (time >= expiry && (!hasView || time >= expiry + 4))) {
          figure.visible = false;
          if (!directed) eligibleAt = time + 55 + random() * 55;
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
    dispose() { figure.removeFromParent(); shadow.dispose(); collar.dispose(); }
  };
}
