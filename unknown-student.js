import {MeshBasicMaterial, Vector3} from 'three';

const down = new Vector3(0, -1, 0);
const up = new Vector3(0, 1, 0);
const angles = [.84, 1.12, 1.48, 2.17, 2.77];
export const detectionTime = .2;

export function createUnknownStudent(parent, rig, hit) {
  const figure = rig.root;
  const shadow = new MeshBasicMaterial({color: 0x070809});
  figure.traverse(part => { if (part.isMesh) part.material = shadow; });
  figure.visible = false;
  parent.add(figure);

  const gaze = new Vector3(), probe = new Vector3(), target = new Vector3();
  const screen = new Vector3(), direction = new Vector3(), floorPoint = new Vector3();
  let time = 0, nextEvent = 18, appearedAt = 0, seenFor = 0, wasSeen = false;

  function onscreen(camera, point, margin) {
    screen.copy(point).project(camera);
    return Math.abs(screen.x) < margin && Math.abs(screen.y) < margin && screen.z >= -1 && screen.z <= 1;
  }

  function visibleFrom(camera, point) {
    direction.subVectors(point, camera.position);
    const distance = direction.length();
    return distance > .1 && !hit(camera.position, direction.divideScalar(distance), distance - .04);
  }

  function findSpot(camera, eye) {
    camera.getWorldDirection(gaze);
    const forward = Math.atan2(gaze.x, gaze.z);
    const side = Math.random() < .5 ? -1 : 1;
    for (const length of [6.5, 5, 8]) {
      for (const offset of angles) {
        for (const sign of [side, -side]) {
          const angle = forward + offset * sign;
          probe.set(camera.position.x + Math.sin(angle) * length, camera.position.y + .15,
            camera.position.z + Math.cos(angle) * length);
          const floor = hit(probe, down, eye + .73);
          if (!floor || Math.abs(floor.point.y - camera.position.y + eye) > .55) continue;
          floorPoint.copy(floor.point);
          probe.copy(floorPoint).y += .06;
          if (hit(probe, up, 1.55)) continue;
          target.copy(floorPoint).y += 1.36;
          // Only place it outside the current view and where a turn can reveal it.
          if (onscreen(camera, target, 1.15) || !visibleFrom(camera, target)) continue;
          return true;
        }
      }
    }
    return false;
  }

  return {
    update(dt, camera, eye) {
      if (!camera) return false;
      time += dt;
      if (figure.visible) {
        target.copy(figure.position).y += 1.36;
        camera.getWorldDirection(gaze);
        const looking = gaze.dot(direction.subVectors(target, camera.position).normalize()) > .88;
        const seen = looking && onscreen(camera, target, 1) && visibleFrom(camera, target);
        seenFor = seen && wasSeen ? seenFor + dt : 0;
        wasSeen = seen;
        if (seenFor + 1e-9 >= detectionTime || (!seen && time - appearedAt > 13)) {
          figure.visible = false;
          nextEvent = time + 45 + Math.random() * 45;
          return true;
        }
        return false;
      }
      if (time < nextEvent) return false;
      nextEvent = time + 8;
      if (!findSpot(camera, eye)) return false;
      appearedAt = time;
      seenFor = 0;
      wasSeen = false;
      figure.position.copy(floorPoint);
      figure.rotation.y = Math.atan2(figure.position.x - camera.position.x, figure.position.z - camera.position.z);
      figure.visible = true;
      return true;
    },
    dispose() { shadow.dispose(); }
  };
}
