import {Vector3, BufferGeometry, Float32BufferAttribute, Points, ShaderMaterial, AdditiveBlending} from 'three';
import {eveningTime, setEveningSources} from './after-hours-field.js';
import {createAfterHours, eveningZone, takeLight} from './after-hours.js';
import {updateAfterHoursAudio} from './school-audio.js';

// Each lamp is a separate, depth-tested source. One draw for all pendant
// halos; no fullscreen bloom and no extra camera. Hide it outside the atrium.
function pendantGlass(bulbs) {
  if (!bulbs.length) return null;
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new Float32BufferAttribute(
      bulbs.flatMap((p) => p.toArray()),
      3
    )
  );
  const material = new ShaderMaterial({
    depthWrite: false,
    transparent: true,
    blending: AdditiveBlending,
    vertexShader: `
      void main(){
        vec4 v=modelViewMatrix*vec4(position,1.);
        v.xyz -= normalize(v.xyz+vec3(1e-5))*.085;
        gl_Position=projectionMatrix*v;
        gl_PointSize=clamp(345./max(.1,-v.z),3.,74.);
      }`,
    fragmentShader: `
      void main(){
        vec2 q=gl_PointCoord-.5;
        float d=dot(q,q);
        float a=(.13*exp(-19.*d)+.42*exp(-230.*d))*(1.-smoothstep(.17,.25,d));
        gl_FragColor=vec4(1.,.54,.18,a);
      }`,
  });
  const glass = new Points(geometry, material);
  glass.name = 'Pendant light scatter';
  glass.renderOrder = 2;
  return glass;
}

export function createEveningScene({field, map, scene, doors, cast, random}) {
  const director = createAfterHours(random);
  const glass = pendantGlass(field.bulbs);
  if (glass) scene.add(glass);
  const passages = [];
  for (const hinge of new Set(doors.values())) {
    const bounds = hinge.userData.leafBounds;
    if (!bounds) continue;
    passages.push({hinge, center: hinge.localToWorld(bounds.getCenter(new Vector3()))});
  }
  const gallery = map.spawns.find((p) => p.id === 'glass-gallery')?.position;
  const row = gallery
    ? field.anchors
        .filter(
          (p) =>
            Math.abs(p.x - gallery[0]) < 1.9 &&
            p.y > gallery[1] &&
            p.y < gallery[1] + 2.7 &&
            p.z > gallery[2] + 1 &&
            p.z < gallery[2] + 20
        )
        .sort((a, b) => b.z - a.z)
    : [];
  const lamps = row.length ? [row[Math.floor(row.length * 0.6)], row[row.length - 1]] : [];
  const direction = new Vector3(),
    delta = new Vector3(),
    down = new Vector3(0, -1, 0);
  let last,
    zone = 'corridor',
    probe = 0,
    nextRay = 0,
    occluded = false,
    pool = 0,
    time = 0,
    paint = 0;
  let doorway,
    loss = 0,
    open = 0,
    lastMode;
  const frame = {mode: null, phase: 'idle', active: false};
  function reset() {
    director.reset();
    probe = nextRay = loss = paint = time = open = 0;
    last = doorway = lastMode = null;
    frame.active = false;
    frame.phase = 'idle';
    frame.kind = null;
    frame.strength = 0;
    updateAfterHoursAudio(frame);
    setEveningSources(null, 0, null, 0);
    eveningTime(0);
  }
  function tick(dt, s) {
    const {camera, mode, active, low, quietMode, zoneHint, eye, game} = s;
    const pos = camera.position;
    if (lastMode !== mode) {
      reset();
      lastMode = mode;
    }
    if (glass) glass.visible = !low && pos.distanceToSquared(field.bulbs[0]) < 24 * 24;
    let changed = false;
    if (active) {
      time += dt;
      if (time >= probe) {
        probe = time + 0.42;
        const hit = cast(pos, down, eye + 0.57);
        const floor = hit?.object?.material?.name ?? '';
        const sample = field.sample(pos);
        zone = eveningZone(pos, floor, zoneHint, sample, map);
        pool = sample.pool;
        let best = 100;
        doorway = null;
        for (const entry of passages) {
          const d = pos.distanceToSquared(entry.center);
          if (d < best && Math.abs(pos.y - entry.center.y) < 1.95 && Math.abs(entry.hinge.rotation.y) > 0.015) {
            doorway = entry;
            best = d;
          }
        }
      }
      if (!quietMode && !low && time >= paint) {
        paint = time + 0.125;
        eveningTime(time);
        // Let movement and existing idle rendering sample the subtle air.
        // Only a real change of light should force a render.
      }
    }
    camera.getWorldDirection(direction);
    const e = director.tick(dt, {...s, zone, pool, round: game?.round}, (kind, rng) => {
      let chosen,
        best = -Infinity;
      for (const lamp of field.anchors) {
        delta.subVectors(lamp, pos);
        const d = delta.length();
        if (
          delta.y < 0.38 ||
          delta.y > (zone === 'gym' || zone === 'hall' ? 6.3 : 2.48) ||
          d < 3 ||
          d > 13 ||
          lamp === last
        )
          continue;
        const front = delta.dot(direction) / d;
        const score = (kind === 'relay' ? front : -front) * 0.79 + rng() * 0.64 - Math.abs(d - 7) * 0.063;
        if (score > best) {
          chosen = lamp;
          best = score;
        }
      }
      if (chosen) {
        last = chosen;
        nextRay = 0;
      }
      return chosen;
    });
    let pan = 0,
      distance = 0;
    if (e.source) {
      delta.subVectors(e.source, pos);
      if (e.kind === 'drag' || e.kind === 'footfall') delta.y = 0.13 - eye;
      distance = delta.length();
      pan = (direction.x * delta.z - direction.z * delta.x) / Math.max(distance, 0.01);
      if (time >= nextRay) {
        nextRay = time + 0.2;
        occluded = distance > 0.42 && Boolean(cast(pos, delta.divideScalar(distance), distance - 0.34));
      }
    }
    Object.assign(frame, {
      zone,
      mode,
      active,
      phase: e.phase,
      kind: e.kind,
      pan,
      distance,
      occluded,
      strength: e.strength,
    });
    updateAfterHoursAudio(frame);
    const shot =
      active &&
      s.shared &&
      mode === 'operators' &&
      !quietMode &&
      !s.disabled &&
      game?.phase === 'round' &&
      takeLight(game.operators, game.round, lamps);
    const next = shot ? shot.loss : e.loss;
    const angle = doorway ? Math.abs(Math.sin(doorway.hinge.rotation.y)) : 0;
    const spill = doorway ? angle * Math.min(1, Math.max(0, (10 - pos.distanceTo(doorway.center)) / 3)) : 0;
    changed = next !== loss || open !== spill;
    open = spill;
    loss = next;
    setEveningSources(shot?.point ?? e.source, next, doorway?.center, spill);
    return changed;
  }
  return {
    tick,
    reset,
    review: director.review,
    get busy() {
      return director.busy;
    },
    state: () => ({
      ...frame,
      loss,
      open,
      lamps: lamps.length,
      anchors: field.anchors.length,
      bulbs: field.bulbs.length,
    }),
    dispose() {
      reset();
      if (glass) {
        glass.removeFromParent();
        glass.geometry.dispose();
        glass.material.dispose();
      }
    },
  };
}
