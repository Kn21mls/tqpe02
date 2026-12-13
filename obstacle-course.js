import {Matrix3, Vector3} from 'three';

const gateRadius = .54;
const timeLimit = 90_000;
const prefix = 'nis-obstacle-v2:';
const validTime = value => Number.isSafeInteger(value) && value > 0 && value <= timeLimit;

// Runtime geometry decides where a course fits; no Blender object names or retained mesh references.
export function findObstacleCourse(start, yaw, probe, clear) {
  for (const angle of [yaw, yaw + Math.PI / 2, yaw - Math.PI / 2, yaw + Math.PI]) {
    const forward = [-Math.sin(angle), -Math.cos(angle)];
    const side = [Math.cos(angle), -Math.sin(angle)];
    for (const sign of [-1, 1]) {
      let from = start;
      const gates = [];
      for (const [depth, offset, jump] of [[2.1, .85, false], [4.2, -.85, true], [6.3, 0, false]]) {
        const position = [start[0] + depth * forward[0] + sign * offset * side[0], start[1],
          start[2] + depth * forward[1] + sign * offset * side[1]];
        const floor = probe(position);
        if (!Number.isFinite(floor) || Math.abs(floor - start[1]) > .12) break;
        position[1] = floor;
        if (!clear(from, position, jump)) break;
        gates.push({position, jump});
        from = position;
      }
      if (gates.length === 3) return gates;
    }
  }
  return null;
}

export function obstacleRecordKey(mapVersion, gates, start = []) {
  return prefix + mapVersion + ':' + start.map(n => Math.round(n * 5)).join(',') + ':' + gates.flatMap(({position, jump}) =>
    [...position.map(value => Math.round(value * 5)), Number(jump)]).join(',');
}

function readBest(key, storage) {
  try {
    const best = Number(storage()?.getItem(key));
    return validTime(best) ? best : null;
  } catch { return null; }
}

const deviceStorage = () => globalThis.localStorage;

export function readObstacleBest(mapVersion, gates, start, storage = deviceStorage) {
  return readBest(obstacleRecordKey(mapVersion, gates, start), storage);
}

export function createObstacleTrial(gates, mapVersion, startedAt, storage = deviceStorage, start) {
  const key = obstacleRecordKey(mapVersion, gates, start);
  const read = () => readBest(key, storage);
  let state = {phase: 'running', next: 0, total: gates.length, elapsed: 0, best: read()};

  return {
    gates,
    get state() { return state; },
    update(now, position, {grounded, valid}) {
      if (state.phase !== 'running') return false;
      const elapsed = Math.max(1, Math.round(now - startedAt));
      if (!valid || elapsed > timeLimit) {
        state = {...state, phase: 'cancelled'};
        return true;
      }
      const gate = gates[state.next];
      const [x, y, z] = gate.position;
      const rise = position[1] - y;
      if (Math.hypot(position[0] - x, position[2] - z) > gateRadius ||
          (gate.jump ? grounded || rise < .18 || rise > 1.4 : !grounded || Math.abs(rise) > .24)) return false;
      const next = state.next + 1;
      state = {...state, next, elapsed};
      if (next === gates.length) {
        const previous = [state.best, read()].filter(validTime);
        const best = Math.min(elapsed, ...previous);
        if (best === elapsed) {
          try { storage()?.setItem(key, String(best)); } catch {}
        }
        state = {...state, phase: 'finished', best};
      }
      return true;
    },
  };
}
// Shared between the browser's current map collision and the shipped-GLB acceptance test.
export function createObstacleProbe(hit, {bodyRadius, standingEye}) {
  const obstacleDirection = new Vector3(), obstacleProbe = new Vector3(), obstacleNormal = new Vector3();
  const obstacleNormalMatrix = new Matrix3(), down = new Vector3(0, -1, 0), up = new Vector3(0, 1, 0);
  function floor([x, y, z]) {
    const contact = hit(obstacleProbe.set(x, y + .20, z), down, .36);
    if (!contact?.face) return null;
    obstacleNormal.copy(contact.face.normal)
      .applyNormalMatrix(obstacleNormalMatrix.getNormalMatrix(contact.object.matrixWorld));
    return obstacleNormal.y >= .85 ? contact.point.y : null;
  }

  function pathClear(from, to, jump) {
    const [x, y, z] = from;
    const dx = to[0] - x, dz = to[2] - z;
    const distance = Math.hypot(dx, dz);
    if (!distance) return false;
    obstacleDirection.set(dx / distance, 0, dz / distance);
    const sx = -obstacleDirection.z, sz = obstacleDirection.x;
    for (const lateral of [-bodyRadius, 0, bodyRadius]) {
      for (const height of [.08, standingEye * .55, standingEye + (jump ? .70 : .12)]) {
        if (hit(obstacleProbe.set(x + sx * lateral, Math.max(y, to[1]) + height, z + sz * lateral),
            obstacleDirection, distance + .30)) return false;
      }
      const steps = Math.ceil(distance / .30);
      for (let step = 0; step <= steps; step++) {
        const along = step / steps;
        if (floor([x + dx * along + sx * lateral, y, z + dz * along + sz * lateral]) == null) return false;
      }
    }
    if (jump && hit(obstacleProbe.set(to[0], to[1] + .37, to[2]), up, standingEye + .70)) return false;
    return true;
  }
  return {floor, pathClear};
}
