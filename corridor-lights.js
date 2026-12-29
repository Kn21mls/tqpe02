import {Vector3, Vector4} from 'three';

export const corridorFixtureMaterial = name => /^(led_panel|led_off|fluor_tube|Panel diffuser|kz_led_panel_600_|NIS2  \|  lamp|A • Линейная лампа|V104 • Лампа холл)/.test(name);
export const corridorFade = {value: Array.from({length: 3}, () => new Vector4(0, 0, 0, 0))};
const floorGap = .45, ageLimit = 16, spacing = 1.8, segmentLimit = 9;
const delay = .55, fadeOut = .65, recoverAt = 4, fadeIn = 1.4;
const obstructionPollInterval = .24;
const humRadius = 9;

export function createCorridorLightCue(findFixture, output = corridorFade, corridorAt = () => true, segmentClear = () => true, onLampLoss, onLampRestore) {
  const trail = [];
  const gaze = new Vector3(), probe = new Vector3(), origin = new Vector3(), last = new Vector3();
  const midpoint = new Vector3();
  const audible = [], restoreAnnounced = [];
  let lampLoss = 0, audioCheckAt = 0;
  function soundLoss(value) {
    const band = Math.round(value * 16) / 16;
    if (lampLoss === band) return;
    lampLoss = band;
    onLampLoss?.(band);
  }
  let clock = 0, poll = 0, hasLast = false, event = null, started = 0, checkObstructionAt = 0;
  function reset() {
    const changed = Boolean(event);
    event = null;
    audible.length = 0;
    restoreAnnounced.length = 0;
    soundLoss(0);
    hasLast = false;
    trail.length = 0;
    for (const slot of output.value) slot.set(0, 0, 0, 0);
    return changed;
  }
  return {
    update(dt, camera, walking, blocked) {
      clock += dt;
      if (blocked) {
        const active = Boolean(event);
        reset();
        return active;
      }
      if (walking && clock >= poll) {
        poll = clock + .23;
        const position = camera.position;
        if (!hasLast || position.distanceToSquared(last) > .28 ** 2) {
          last.copy(position);
          hasLast = true;
          const at = findFixture(probe.copy(position));
          if (at && !trail.some(item => item.at.distanceToSquared(at) < spacing ** 2)) {
            trail.push({at: at.clone(), eyeY: position.y, time: clock});
            if (trail.length > 8) trail.shift();
          }
        }
      }
      while (trail.length && clock - trail[0].time > ageLimit) trail.shift();
      if (!event) return false;
      // Keep the effect at the original authored corridor; restore when
      // leaving it rather than revealing a darkened room on another floor.
      if (Math.abs(camera.position.y - origin.y) > .85 || camera.position.distanceToSquared(origin) > 13 ** 2) {
        reset();
        return true;
      }
      // Doors can move after a cue starts. Recheck the original corridor
      // rather than the camera's new heading; restore the entire row if it
      // becomes divided. The short, rare event is the only path that polls.
      if (clock >= checkObstructionAt) {
        checkObstructionAt = clock + obstructionPollInterval;
        if (event.some(fixture => !segmentClear(origin, fixture))) {
          reset();
          return true;
        }
      }
      if (onLampLoss && clock >= audioCheckAt) {
        audioCheckAt = clock + obstructionPollInterval;
        for (let i = 0; i < event.length; i++) {
          audible[i] = segmentClear(camera.position, event[i]);
        }
      }
      let active = false, nearbyLoss = 0;
      for (let i = 0; i < event.length; i++) {
        const elapsed = clock - started - delay * i;
        const t = Math.max(0, Math.min(1, elapsed / fadeOut, (recoverAt + fadeIn - elapsed) / fadeIn));
        const dim = t * t * (3 - 2 * t);
        output.value[i].w = dim;
        const restoring = onLampRestore && !restoreAnnounced[i] && elapsed >= recoverAt + .48;
        if (restoring) restoreAnnounced[i] = true;
        if (audible[i]) {
          const distance = Math.hypot(camera.position.x - event[i].x, camera.position.z - event[i].z);
          nearbyLoss = Math.max(nearbyLoss, dim * Math.max(0, 1 - distance / humRadius));
          // The selected fixture, not listener distance or reset, owns this
          // one shot. Consume it when it crosses phase even if unheard.
          if (restoring && distance < humRadius && elapsed < recoverAt + fadeIn) onLampRestore(event[i]);
        }
        active ||= elapsed < recoverAt + fadeIn;
      }
      if (!active) reset();
      else soundLoss(nearbyLoss);
      return true;
    },
    tryCue(camera) {
      if (!camera || event) return false;
      camera.getWorldDirection(gaze);
      gaze.y = 0;
      if (gaze.lengthSq() < .25) return false;
      gaze.normalize();
      const p = camera.position;
      const chain = trail.slice().reverse().filter(({at, eyeY}) => {
        if (Math.abs(p.y - eyeY) > floorGap) return false;
        const x = p.x - at.x, z = p.z - at.z;
        const distance = x * gaze.x + z * gaze.z;
        return distance >= 1.9 && distance <= segmentLimit &&
          Math.abs(x * gaze.z - z * gaze.x) <= 1.1;
      });
      if (chain.length < 2) return false;
      // Start just after the player, then move back along the travelled row.
      // Refuse stale backtracking points or gaps (e.g. separate rooms).
      const forward = at => (p.x - at.x) * gaze.x + (p.z - at.z) * gaze.z;
      if (!segmentClear(p, chain[0].at)) return false;
      const events = [chain[0].at];
      for (const {at} of chain.slice(1)) {
        const gap = forward(at) - forward(events.at(-1));
        if (gap < 1.4 || gap > 4.8 || !segmentClear(p, at)) break;
        events.push(at);
        if (events.length === output.value.length) break;
      }
      if (events.length < 2) return false;
      midpoint.copy(events[0]).lerp(events.at(-1), .5).y = p.y;
      if (!corridorAt(p, gaze) || !corridorAt(midpoint, gaze)) return false;
      origin.copy(p);
      event = events;
      started = audioCheckAt = clock;
      checkObstructionAt = started + obstructionPollInterval;
      for (let i = 0; i < event.length; i++) {
        const {x, y, z} = event[i];
        output.value[i].set(x, y, z, 0);
      }
      return true;
    },
    reset
  };
}

// The map bundles several fixtures in a single material/mesh. Apply the cue
// in world space so the other instances and shared surfaces stay unchanged.
export function corridorShade(shader, position, fixture = false) {
  shader.uniforms.corridorFade = corridorFade;
  shader.fragmentShader = `uniform vec4 corridorFade[3];
    float corridorDim(vec3 p) {
      float result = 0.;
      for (int i = 0; i < 3; i++) {
        vec3 offset = p - corridorFade[i].xyz;
        float radial = 1. - smoothstep(${fixture ? '.40, .95' : '.75, 2.35'}, length(offset.xz));
        float level = ${fixture ? '1. - smoothstep(.10, .32, abs(offset.y))' :
          'smoothstep(-3.3, -2.65, offset.y) * (1. - smoothstep(.03, .32, offset.y))'};
        result = max(result, corridorFade[i].w * radial * level);
      }
      return result;
    }
    ` + shader.fragmentShader;
  const hasFade = 'corridorFade[0].w + corridorFade[1].w + corridorFade[2].w > 0.';
  if (fixture) {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>\n if (${hasFade}) totalEmissiveRadiance *= 1. - corridorDim(${position});`);
  } else {
    shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>',
      `#include <aomap_fragment>\n if (${hasFade}) {\n float corridorDarkening = corridorDim(${position});\n reflectedLight.indirectDiffuse *= 1. - .72 * corridorDarkening;\n reflectedLight.indirectSpecular *= 1. - .65 * corridorDarkening;\n }`);
  }
}
