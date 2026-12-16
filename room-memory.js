import {Vector3} from 'three';
import {worldSoundSource} from './audio-spatial.js';

const up = new Vector3(0, 1, 0), down = new Vector3(0, -1, 0);

// Temporary listening positions only. No map IDs, cross-session history or
// persistent coordinates; all three sounds belong to the existing director.
export function createRoomMemory(hit, beat, random = Math.random, hearBuilding = () => true) {
  const visits = [], source = new Vector3(), heading = new Vector3(), ray = new Vector3();
  const origin = new Vector3(), audibleSource = new Vector3();
  let sample = 0, still = 0, playing = false, lastKind, audibleAt = 0;
  let home;

  function remember(at) {
    home = undefined;
    for (const place of visits) {
      const d = at.distanceToSquared(place.at);
      if (d >= 36) place.left = true;
      if (d <= 4 && Math.abs(place.at.y - at.y) < .8) home = place;
    }
    if (!home) {
      home = {at: at.clone(), samples: 0, left: false};
      visits.push(home);
      if (visits.length > 16) visits.shift();
    }
    if (!home.left) home.samples++;
  }

  function returned(at) {
    if (!home?.left || home.samples < 7 || home.used || home.at.distanceToSquared(at) > 4) return false;
    // No return through a partition or to a different floor.
    const d = ray.subVectors(home.at, at).length();
    return Math.abs(at.y - home.at.y) < .8 && (d < .01 || !hit(at, ray.divideScalar(d), d));
  }

  function locate(kind, camera, eye) {
    const at = camera.position;
    if (kind === 'hush') return returned(at) ? {point: home.at.clone(), blocked: false} : null;
    if (kind === 'after') {
      // A small after-sound at a real ceiling, never on an empty ray.
      const ceiling = hit(at, up, 7);
      if (!ceiling?.point || ceiling.point.y - at.y < .65) return null;
      source.copy(ceiling.point).y -= .1;
    } else if (kind === 'step') {
      if (still < 1.2) return null;
      // A different gait, offset beyond a shoulder. Keep a fixed world point
      // when the listener turns, on a nearby continuous walking surface.
      camera.getWorldDirection(heading);
      heading.y = 0;
      if (heading.lengthSq() < .25) return null;
      heading.normalize().applyAxisAngle(up, Math.PI + (random() < .5 ? -.48 : .48));
      source.copy(at).addScaledVector(heading, 3.4 + random() * 1.2);
      const floor = hit(source, down, eye + .4);
      if (!floor?.point || Math.abs(floor.point.y + eye - at.y) > .28) return null;
      source.copy(floor.point).y += .24;
    } else return null;
    const result = worldSoundSource(at, source, ray, hit, 8);
    return result && !result.blocked ? result : null;
  }

  function cancel() {
    if (playing) beat.cancel();
    playing = false;
    still = 0;
  }

  return {
    get playing() { return playing; },
    update(dt, camera, walking) {
      const at = camera.position;
      still = walking ? 0 : still + dt;
      sample -= dt;
      if (sample <= 0) {
        sample = .5;
        if (!hearBuilding()) {
          // Silence is not a familiar sound. A muted visit cannot establish
          // a listening history for a missing fixture after unmuting.
          cancel();
          visits.length = 0;
          home = undefined;
          return;
        }
        remember(at);
      }
      if (!playing) return;
      if (at.distanceToSquared(origin) > 5 ** 2 || Math.abs(at.y - origin.y) > .85) return cancel();
      audibleAt -= dt;
      if (audibleAt <= 0) {
        audibleAt = .24;
        // Occlude against the fixed emitter, not the original listener.
        // A moving door can cover the cue even if the listener hasn't moved.
        const d = ray.subVectors(audibleSource, at).length();
        if (d > .10 && hit(at, ray.divideScalar(d), d - .06)) return cancel();
      }
      playing = beat.update(dt, true);
    },
    trySound(camera, eye, intensity, requested) {
      if (playing || !(intensity > 0) || !hearBuilding()) return false;
      // A return can remain completely ordinary. Some breaks have no
      // aftermath; others have just one mechanical response and no figure.
      const familiar = !requested && returned(camera.position);
      const kind = requested ?? (familiar && random() < .65 ? 'hush' :
        still >= 1.2 && random() < .52 ? 'step' : 'after');
      if (!requested && kind === lastKind) return false;
      // A failed cue still consumes this window. Do not reroll after
      // geometry or the mixer refuses the one sound selected.
      const point = familiar && kind === 'hush' ?
        {point: home.at.clone(), blocked: false} : locate(kind, camera, eye);
      if (!point || !beat.start(kind, point, intensity)) return false;
      if (kind === 'hush') home.used = true;
      origin.copy(camera.position);
      audibleSource.copy(point.point);
      audibleAt = .24;
      lastKind = kind;
      playing = true;
      return true;
    },
    cancel,
    clear() {
      cancel();
      sample = 0;
      home = undefined;
      visits.length = 0;
    }
  };
}
