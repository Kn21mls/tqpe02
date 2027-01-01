import {Group, Vector3} from 'three';
import {createHuntPanels} from './hunt-panels.js';
import {createHuntRound} from './hunt-round.js';
import {bypassHuntObstruction, createHuntPath, freshHuntBranch} from './hunt-search.js';
import {soloLid} from './hunt-decision.js';
import {huntRules, huntSoundAudible, panelCount} from './hunt-rules.js';

// Hall Monitor AI for the solo round, after the design doc «Режим — Охота Дежурного»:
// patrol → check a noise → chase → search the last known spot → patrol, plus a retreat
// when it has pressed the player for too long (the menace gauge of Alien: Isolation).
const activationDistance = huntRules.reach;
const catchDistance = .98;
const patrolSpeed = 1.65;
const checkSpeed = 2.4;
const chaseSpeed = 4.6;
const sightRange = 16;
const up = new Vector3(0, 1, 0);
const sightCone = Math.cos(50 * Math.PI / 180);   // 100° cone
const senseRange = 1.5;                           // ignores the view cone, not solid occluders
const loseAfter = 2;
const blockedCheckTime = 2;
const blockedPatrolTime = 2;
const searchRadius = 2.4;
const searchProbeInterval = .38;
const pressureRange = 12;
const pressureWindow = 40;
const pressureLimit = 25;
const retreatTime = [15, 20];
const arrows = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];

export function createHuntSession({scene, arena, layout, hit, night = {}, onStatus, onStep, onSpark, openDoor, inspectRouteDoors = false, monitor, headStart, onCapture, onNavigation, nearbyCovers = () => [], reducedCapture = () => false, random = Math.random}) {
  const {pace = 1, reaction = .5, searchTime = 6} = night;
  const count = Math.min(night.panels ?? panelCount(1), layout?.length || arena.taskNodes.length);
  const tasks = layout?.length >= count ? layout.slice(0, count) : arena.taskNodes.slice(0, count);
  const round = createHuntRound({taskCount: tasks.length, headStart, seconds: night.seconds});
  const actors = new Group();
  monitor.root.position.copy(arena.hunterStart.position);
  actors.add(monitor.root);

  const panels = createHuntPanels(scene, tasks);
  const {stations} = panels;
  scene.add(actors);

  const origin = new Vector3(), target = new Vector3(), ray = new Vector3(), playerFeet = new Vector3();
  const facingVector = new Vector3();
  const patrol = [...tasks.map(task => task.approach ?? arena.nearestNode(task.position)), arena.first, arena.hunterStart];
  let current = arena.hunterStart, destination = null, patrolIndex = 0, steps = 0;
  let mode = 'patrol', modeTime = 0, goal = null, lastSeen = null, unseen = 0, spotted = 0;
  let searchOrigin = null, searchReached = false;
  let searchRoute = [], searchProbeAt = 0, searchDetours = 0;
  let distractionLeft = 0, coverProbe = null, coverProbeUsed = false;
  const searchInspected = new Set();
  let awareness = 0, contact = 0, visiblePlayer = false, retreatLeft = 0;
  let reportAt = 0, previousResult = '', facing = 0, sparkUntil = 0, sparkTask = -1;
  let watchedCover, capture, coverStall = 0, closestCover = Infinity;
  const coverFeet = new Vector3();
  const path = createHuntPath(arena.route, searchEdgeClear, onNavigation);
  let heading = 0, scanBearing = 0, scanTime = 0;
  let stepDelay = 0, heardDoor = null;
  let lead = '', cause = ''; // The sound he follows, and what started the chase.
  let patrolDoor = null, routeDoorRetry = 0, routeDoorPause = 0;
  const latch = new Vector3();
  const pressure = [];

  function clearRay(from, to) {
    const distance = ray.subVectors(to, from).length();
    if (distance < .12) return true;
    ray.divideScalar(distance);
    if (hit(from, ray, distance - .09)) return false;
    return !hit(to, ray.negate(), distance - .09);
  }

  function nearbyStation(position, state) {
    return stations.findIndex(({box}, index) => !state.done.includes(index)
      && box.position.distanceToSquared(position) < activationDistance ** 2
      && clearRay(position, box.position));
  }

  function setMode(next, node = null) {
    if (mode !== next) {
      mode = next;
      modeTime = 0;
      destination = null;
      path.reset();
      searchOrigin = next === 'search' ? node : null;
      searchReached = false;
      searchRoute = [];
      searchInspected.clear();
      searchProbeAt = searchDetours = 0;
      coverProbe = null;
      coverProbeUsed = false;
      scanTime = 0;
      scanBearing = heading;
    }
    goal = node;
  }

  function report(position) {
    if (!onStatus) return;
    const state = round.state;
    const nearTask = state.phase === 'round' ? nearbyStation(position, state) : -1;
    const from = arena.nearestNode(position);
    const stationStatus = stations.map(({box}, index) => {
      const done = state.done.includes(index);
      let arrow = '';
      if (!done && index !== nearTask && !state.result) {
        const task = tasks[index];
        // A guided station can deliberately return no next hop at its
        // approach or off the checked route. Never draw through the wall.
        const next = task.toward ? task.toward(from)?.position
          : task.mounted ? box.position : arena.route(from, task)[0]?.position ?? box.position;
        if (next) {
          const bearing = Math.atan2(next.x - position.x, position.z - next.z) + facing;
          const sector = Math.round(bearing / (Math.PI / 4)) % arrows.length;
          arrow = arrows[(sector + arrows.length) % arrows.length];
        }
      }
      return {index, distance: Math.round(box.position.distanceTo(position)), arrow, done};
    });
    onStatus?.({
      ...state, nearTask, cause: state.result === 'caught' ? cause || 'seen' : '', stations: stationStatus, chasing: !state.result && mode === 'chase',
      spark: sparkUntil > 0 ? sparkTask : -1,
    });
  }

  // Sound the player made: the monitor walks over to check unless it is busy chasing or retreating.
  function noise(position, radius, footstep = false, sound = 'thing') {
    if (round.state.phase !== 'round' || mode === 'chase' || mode === 'retreat' || visiblePlayer || distractionLeft > 0) return false;
    const feet = monitor.root.position;
    if (capture || feet.distanceToSquared(position) > radius * radius) return false;
    origin.copy(feet).y += 1.35;
    target.copy(position).y += .16;
    if (!huntSoundAudible(feet, position, radius, clearRay(origin, target))) return false;
    // Investigate a distinct impact long enough for a distraction to work.
    // A visible student can still trigger a chase immediately.
    stepDelay = footstep ? .38 : .95;
    const node = arena.nearestNode(position);
    if (mode === 'check' && node !== goal) {
      destination = null;
      path.reset();
      modeTime = 0;
    }
    setMode('check', node);
    lead = sound;
    return true;
  }

  function thrownImpact(position, strength) {
    if (!Number.isFinite(strength) || strength < .12 || !noise(position, 5 + 9 * Math.min(1, strength))) return false;
    // Soft follow-up contacts and steps cannot pull him away mid-investigation.
    distractionLeft = 3.5;
    heardDoor = null;
    return true;
  }

  function findClueCover(from) {
    const eyePoint = from.position.clone().addScaledVector(up, 1.45);
    let best, distance = 2.7 ** 2;
    for (const spot of nearbyCovers(eyePoint, 3)) {
      const dist = spot.entry.distanceToSquared(eyePoint);
      if (dist > distance || Math.abs(spot.entry.y - eyePoint.y) > .7 || !clearRay(eyePoint, spot.entry)) continue;
      const node = arena.nearestNode(spot.entry.clone().addScaledVector(up, -1.62));
      if (Math.abs(node.position.y - from.position.y) > .46 || node.position.distanceToSquared(from.position) > 3.1 ** 2) continue;
      best = {node, entry:spot.entry};
      distance = dist;
    }
    return best;
  }

  // Only a real moving leaf leaves a clue. Re-check the latch from the
  // monitor's side before using the same obstructible swing as the player.
  function doorSound(hinge, centre, closing) {
    if (heardDoor?.hinge === hinge) heardDoor = null;
    const heard = noise(centre, huntRules.doorNoise, false, 'door');
    if (!closing || !openDoor || round.state.phase !== 'round' || capture) return;
    if (!heard && !(mode === 'chase' && monitor.root.position.distanceTo(centre) < 3.4)) return;
    heardDoor = {hinge, left:5, wait:0};
  }

  function inspectDoor(dt) {
    const clue = heardDoor;
    if (!clue) return false;
    if ((clue.left -= dt) <= 0 || mode === 'retreat' || watchedCover || (clue.route && mode !== 'patrol')) {
      heardDoor = null;
      return false;
    }
    const {hinge} = clue;
    if (Math.abs(hinge.rotation.y) > .08) return false;
    hinge.localToWorld(hinge.userData.leafBounds.getCenter(latch));
    origin.copy(monitor.root.position).y += 1.16;
    const range = origin.distanceTo(latch);
    if (range > 1.65 || (mode === 'chase' && visiblePlayer) || range < .05) return false;
    ray.subVectors(latch,origin).normalize();
    const front = hit(origin,ray,range+.12)?.object;
    if (!front || (front !== hinge && !hinge.getObjectById(front.id))) return false;
    const angle = Math.atan2(origin.x-latch.x,origin.z-latch.z);
    monitor.walk(dt,0,angle,false);
    heading = scanBearing = angle;
    if ((clue.wait += dt) >= .72) {
      heardDoor = null;
      openDoor(hinge,monitor.root.position);
      // Wait for the leaf. A barricade can still arrest its swing.
      if (clue.route) {
        patrolDoor = {hinge, destination};
        routeDoorPause = .62;
        return true;
      }
      setMode('search', current);
      searchProbeAt = .62;
    }
    return true;
  }

  function sees(player, distance) {
    if (distance > sightRange) return false;
    if (distance > senseRange) {
      facingVector.set(-Math.sin(heading), 0, -Math.cos(heading));
      ray.set(playerFeet.x - monitor.root.position.x, 0, playerFeet.z - monitor.root.position.z).normalize();
      if (facingVector.dot(ray) < sightCone) return false;
    }
    origin.copy(monitor.root.position).y += 1.46;
    return clearRay(origin, player);
  }

  function witnessCover(spot, player, eye) {
    if (round.state.phase !== 'round' || capture) return false;
    playerFeet.copy(player).y -= eye;
    origin.copy(monitor.root.position).y += 1.46;
    const distance = origin.distanceTo(player);
    if (distance > sightRange || !clearRay(origin, player)) return false;
    facingVector.set(-Math.sin(monitor.root.rotation.y), 0, -Math.cos(monitor.root.rotation.y));
    ray.subVectors(playerFeet, monitor.root.position).setY(0).normalize();
    if (distance > .25 && facingVector.dot(ray) < sightCone) return false;
    if (!clearRay(origin, spot.entry)) return false;
    watchedCover = spot;
    coverStall = unseen = contact = 0;
    closestCover = Infinity;
    visiblePlayer = false;
    destination = null;
    path.reset();
    lastSeen = arena.nearestNode(spot.entry.clone().addScaledVector(up, -1.62));
    setMode('chase', lastSeen);
    cause = 'cover';
    return true;
  }

  function beginCapture(spot) {
    const gentle = reducedCapture();
    capture = {spot, gentle, progress: 0, target: (spot?.inside ?? playerFeet).clone()};
    watchedCover = null;
    if (!spot) capture.target.y += 1.48;
    onCapture?.(capture);
  }

  function animateCapture(dt) {
    const {spot, target, gentle} = capture;
    capture.progress = Math.min(1, capture.progress + dt / (gentle ? .5 : .86));
    const p = capture.progress;
    const reach = Math.min(1, Math.max(0, (p - (spot ? .20 : 0)) / .54));
    monitor.capture?.(target, gentle ? reach * .44 : reach, Boolean(spot));
    onCapture?.(capture);
    if (p < 1) return true;
    capture = null;
    round.advance(0, true);
    return false;
  }

  function speedFor() {
    return mode === 'chase' ? chaseSpeed : (mode === 'check' || mode === 'retreat' ? checkSpeed : patrolSpeed) * pace;
  }

  function nextGoal() {
    if (goal || mode === 'search') return goal;
    const node = patrol[patrolIndex];
    if (current === node) {
      patrolIndex = (patrolIndex + 1) % patrol.length;
      return patrol[patrolIndex];
    }
    return node;
  }

  function searchEdgeClear(from, to) {
    // For the very first edge the Warden may be partway between baked nodes.
    // Query his actual feet rather than routing from the stale graph endpoint.
    const feet = from === current ? monitor.root.position : from.position;
    return bodyClear(feet, to.position);
  }

  // Live furniture and swinging leaves may have left their cached columns.
  // A waist-only ray misses a low object or horizontal bar.
  function bodyClear(feet, end) {
    for (const height of [.82, .37, 1.22]) {
      origin.copy(feet).y += height;
      target.copy(end).y += height;
      if (!clearRay(origin, target)) return false;
    }
    return true;
  }

  function directStep(end, distance, standOff, inReach, dt) {
    const feet = monitor.root.position;
    if (!arena.clearStep(feet, end) || !bodyClear(feet, end)) return null;
    // Only the portion we actually walk needs graph support. A standing
    // student/locker just past the last cell can still be within reach.
    const walk = Math.max(0, distance - standOff);
    if (arena.contains && walk > 0) {
      const samples = Math.ceil(walk / .2);
      for (let i = 1; i <= samples; i++) {
        target.lerpVectors(feet, end, (i / samples) * (walk / distance));
        if (!arena.contains(target.x, target.z, target.y)) return inReach ? 0 : null;
      }
    }
    return Math.min(walk, dt * chaseSpeed);
  }

  function rerouteSearch(blocked) {
    searchRoute = [];
    coverProbe = null;
    if (!searchReached && searchDetours++ < 2) {
      // Look a few existing graph edges ahead so the unchanged shortest path
      // won't immediately select the obstruction again after rejoining.
      const route = arena.route(current, searchOrigin);
      const rejoin = route[Math.min(4, route.length - 1)] ?? searchOrigin;
      searchRoute = bypassHuntObstruction(current, rejoin, (from, to) =>
        (from !== current || to !== blocked) && searchEdgeClear(from, to));
      if (searchRoute.length) return;
    }
    goal = null;
    if (!searchReached) {
      // No short bypass: look around the last reachable side of the blockage.
      // This preserves the original search time cap instead of restarting it.
      searchOrigin = current;
      searchReached = true;
    }
    searchInspected.add(current);
    if (blocked) searchInspected.add(blocked);
    searchProbeAt = modeTime + searchProbeInterval;
  }

  function moveHunter(dt) {
    if (!destination) {
      const aim = nextGoal();
      if (!aim) {
        // The actual rig and sight cone sweep together at an inspected node.
        // This never aims at a player who left the field of view.
        if (mode === 'search' && searchReached) {
          scanTime += dt;
          const angle = scanBearing + 1.17 * Math.sin(scanTime * 2.1);
          monitor.walk(dt, 0, angle, false);
          heading = monitor.root.rotation.y;
        }
        return;
      }
      destination = mode === 'search'
        ? searchRoute.shift() ?? arena.route(current, aim)[0] ?? null
        : path.next(current, aim);
      if (!destination) {
        if (goal && current === goal) goal = null;
        else if (mode === 'search') rerouteSearch(null);
        return;
      }
      // RC07 refits moving leaves over previously open nav links. Inspect
      // only the first visible door on this leg, before the body reaches it.
      if (inspectRouteDoors && mode === 'patrol' && openDoor && !heardDoor && !routeDoorRetry) {
        origin.copy(monitor.root.position).y += .82;
        target.copy(path.peek()?.position ?? destination.position).y += .82;
        ray.subVectors(target, origin);
        const reach = Math.min(1.65, ray.length());
        const hinge = hit(origin, ray.normalize(), reach)?.object?.parent;
        if (hinge?.userData?.roomDoor && hinge.userData.leafBounds && Math.abs(hinge.rotation.y) <= .08) {
          heardDoor = {hinge, left: 1.2, wait: 0, route: true};
          routeDoorRetry = 6;
          if (inspectDoor(dt)) return;
        }
      }
    }
    // A stalled swing is not permission to squeeze through a narrow gap.
    // Keep this leg blocked; the normal patrol timeout can choose another.
    if (patrolDoor) {
      if (mode === 'patrol' && patrolDoor.destination === destination && Math.abs(patrolDoor.hinge.rotation.y) < 1.20) return;
      patrolDoor = null;
    }
    const position = monitor.root.position;
    const distance = position.distanceTo(destination.position);
    const angle = Math.atan2(position.x - destination.position.x, position.z - destination.position.z);
    const running = mode === 'chase';
    const step = Math.min(distance, speedFor() * dt);
    if (distance > .001) {
      // Routes were built with doors closed. Recheck a live segment before following it.
      if (!searchEdgeClear(current, destination)) {
        const blocked = destination;
        destination = null;
        if (mode === 'search') rerouteSearch(blocked);
        else path.block(current, blocked, mode !== 'chase' || visiblePlayer || watchedCover);
        return;
      }
      position.lerp(destination.position, step / distance);
      // Real movement keeps a long investigation alive; a blocked or empty
      // route eventually returns to patrol instead of retrying forever.
      if ((mode === 'check' || mode === 'patrol') && step > 0) modeTime = 0;
      heading = scanBearing = angle;
      scanTime = 0;
      monitor.walk(dt, step, angle, running);
      steps += step;
      if (steps >= (running ? .85 : .72)) {
        steps = 0;
        onStep?.(position, running);
      }
    }
    if (distance <= step + .001) {
      current = destination;
      destination = null;
      if (mode === 'search' && searchReached) {
        searchInspected.add(current);
        searchProbeAt = modeTime + searchProbeInterval;
      }
    }
  }

  function farthestTask(from) {
    let best = arena.hunterStart, far = -1;
    for (const task of tasks) {
      const node = task.approach ?? arena.nearestNode(task.position);
      const distance = node.position.distanceToSquared(from);
      if (distance > far) {
        far = distance;
        best = node;
      }
    }
    return best;
  }

  function trackPressure(dt, active) {
    pressure.push([dt, active]);
    let span = 0, pressed = 0;
    for (let i = pressure.length - 1; i >= 0; i--) {
      span += pressure[i][0];
      if (pressure[i][1]) pressed += pressure[i][0];
      if (span >= pressureWindow) {
        pressure.splice(0, i);
        break;
      }
    }
    return pressed;
  }

  function think(dt, player, distance, speed, hidden) {
    stepDelay = Math.max(0, stepDelay - dt);
    distractionLeft = Math.max(0, distractionLeft - dt);
    awareness -= dt;
    if (awareness <= 0) {
      awareness = 1 / 8;
      visiblePlayer = !hidden && sees(player, distance);
      if (mode !== 'retreat' && mode !== 'chase') {
        if (visiblePlayer) {
          spotted += 1 / 8;
          if (spotted >= reaction) {
            cause = mode === 'check' && lead || 'seen';
            setMode('chase');
            spotted = 0;
          }
        } else {
          spotted = 0;
          if (!hidden && !stepDelay && speed >= 3.6 && distance <= huntRules.runNoise) noise(playerFeet, huntRules.runNoise, true, 'run');
        }
      }
      if (visiblePlayer) lastSeen = arena.nearestNode(playerFeet);
    }
    if (mode === 'patrol' && modeTime >= blockedPatrolTime) {
      // Closed doors can strand one cached leg; check another existing node.
      patrolIndex = (patrolIndex + 1) % patrol.length;
      path.reset();
      modeTime = 0;
      destination = null;
    }
    if (mode === 'chase') {
      unseen = visiblePlayer ? 0 : unseen + dt;
      goal = lastSeen;
      if (unseen >= loseAfter) setMode('search', lastSeen);
    } else if (mode === 'check') {
      if (goal && current === goal && !destination) setMode('search', goal);
      else if (modeTime >= blockedCheckTime) setMode('patrol');
    } else if (mode === 'search') {
      if (modeTime >= searchTime) setMode('patrol');
      else if (searchOrigin) {
        if (current === searchOrigin) {
          searchReached = true;
          searchInspected.add(current);
        }
        if (!searchReached) goal = searchOrigin;
        else if (!destination && coverProbe?.node === current) {
          const point = monitor.root.position, entry = coverProbe.entry;
          scanBearing = Math.atan2(point.x - entry.x, point.z - entry.z);
          scanTime = 0;
          goal = null;
          coverProbe = null;
          searchProbeAt = modeTime + 1;
        } else if (!destination && !coverProbeUsed) {
          // Look at one plausible entrance from where a clue was found.
          // Selection never depends on which hideout the player is using.
          coverProbeUsed = true;
          coverProbe = findClueCover(searchOrigin);
          goal = coverProbe?.node ?? null;
        } else if (!destination && !goal && modeTime >= searchProbeAt && random() < dt * 1.5) {
          searchProbeAt = modeTime + searchProbeInterval;
          searchRoute = freshHuntBranch(current, searchOrigin, searchRadius, searchInspected, searchEdgeClear, random);
          goal = searchRoute.at(-1) ?? null;
        }
      }
    } else if (mode === 'retreat' && (retreatLeft -= dt) <= 0) {
      pressure.length = 0;
      setMode('patrol');
    }
    // Pressure measures pursuit or witnessed proximity, not where a hidden
    // player is now. Retreat away from the last witnessed navigation node.
    const pressureActive = mode === 'chase' || visiblePlayer && lastSeen &&
      monitor.root.position.distanceTo(lastSeen.position) <= pressureRange;
    if (mode !== 'retreat' && trackPressure(dt, Boolean(pressureActive)) > pressureLimit && lastSeen) {
      retreatLeft = retreatTime[0] + random() * (retreatTime[1] - retreatTime[0]);
      setMode('retreat', farthestTask(lastSeen.position));
    }
  }

  return {
    contains: arena.contains,
    get monitor() { return monitor.root; },
    stations,
    get capturing() { return Boolean(capture); },
    witnessCover,
    leaveCover(spot) { if (watchedCover === spot) watchedCover = null; },
    get finished() { return Boolean(round.state.result); },
    get mode() { return mode; },
    actionAt(position) {
      const state = round.state;
      return state.phase === 'round' && nearbyStation(position, state) !== -1;
    },
    taskAt(position) {
      return round.state.phase === 'round' ? nearbyStation(position, round.state) : -1;
    },
    noise, doorSound, thrownImpact,
    panelLidNoise(position, task, quiet = false) {
      const state = round.state;
      if (!stations[task] || state.phase !== 'round' || task !== nearbyStation(position, state)) return false;
      return noise(stations[task].box.position, soloLid(quiet).radius, false, 'lid');
    },
    // A wrong switch order: the panel sparks, the monitor hears it from far away.
    spark(task) {
      const station = stations[task];
      if (!station || round.state.phase !== 'round') return false;
      sparkTask = task;
      sparkUntil = huntRules.sparkMark;
      noise(station.box.position, huntRules.sparkNoise, false, 'spark');
      onSpark?.(station.box.position);
      return true;
    },
    repair(position, task) {
      if (round.state.phase !== 'round' || task !== nearbyStation(position, round.state)) return false;
      if (!round.complete(task)) return false;
      panels.update(round.state.done);
      report(position);
      return true;
    },
    update(dt, clockDelta, player, eye, speed, yaw = 0, hidden = false, entering = false) {
      facing = yaw;
      const state = round.state;
      if (state.result) return false;
      if (capture) {
        if (!animateCapture(dt)) report(player);
        return true;
      }
      sparkUntil = Math.max(0, sparkUntil - clockDelta);
      if (state.phase === 'round') {
        modeTime += clockDelta;
        path.tick(clockDelta);
        playerFeet.copy(player).y -= eye;
        const distance = monitor.root.position.distanceTo(playerFeet);
        if (watchedCover) {
          const spot = watchedCover;
          origin.copy(monitor.root.position).y += 1.32;
          coverFeet.copy(spot.entry).y -= 1.62;
          const remaining = monitor.root.position.distanceTo(coverFeet);
          const inReach = hidden && origin.distanceTo(spot.entry) <= .85 && clearRay(origin, spot.entry);
          const step = remaining < 2.2 ? directStep(coverFeet, remaining, .38, inReach, dt) : null;
          if (step !== null) {
            if (inReach) beginCapture(spot);
            else {
              destination = null;
              path.reset();
              const angle = Math.atan2(monitor.root.position.x - coverFeet.x, monitor.root.position.z - coverFeet.z);
              if (remaining > .001) monitor.root.position.lerp(coverFeet, step / remaining);
              current = arena.nearestNode(monitor.root.position);
              heading = angle;
              monitor.walk(dt, step, angle, true);
            }
          } else moveHunter(dt);
          // Witnessing an entry gives one pursuit, not indefinite knowledge.
          // A sealed approach must not freeze the AI until the round ends.
          if (remaining < closestCover - .08) { closestCover = remaining; coverStall = 0; }
          else if (!capture && (coverStall += clockDelta) >= blockedCheckTime) {
            watchedCover = null;
            onNavigation?.({reason: 'cover-blocked'});
            setMode('search', lastSeen);
          }
          if (!capture) round.advance(clockDelta);
          reportAt -= clockDelta;
          if (reportAt <= 0 || round.state.result) { reportAt = .20; report(player); }
          return true;
        }
        if (hidden || entering) visiblePlayer = false;
        think(clockDelta, player, distance, speed, hidden || entering);
        routeDoorRetry = Math.max(0, routeDoorRetry - clockDelta);
        routeDoorPause = Math.max(0, routeDoorPause - clockDelta);
        const inspecting = inspectDoor(dt) || (routeDoorPause && mode === 'patrol');
        const step = !inspecting && mode === 'chase' && distance < 3.4 && visiblePlayer && sees(player, distance)
          ? directStep(playerFeet, distance, .55, distance <= catchDistance, dt) : null;
        if (inspecting) contact = 0;
        // When the target shares the last route node, close the remaining short distance.
        // Colocated nodes still need line of sight and a floor check to avoid tagging through walls.
        else if (step !== null) {
          destination = null;
          path.reset();
          const angle = Math.atan2(monitor.root.position.x - playerFeet.x, monitor.root.position.z - playerFeet.z);
          if (distance > .001) monitor.root.position.lerp(playerFeet, step / distance);
          heading = angle;
          current = arena.nearestNode(monitor.root.position);
          monitor.walk(dt, step, angle, true);
          steps += step;
          if (steps >= .86) {
            steps = 0;
            onStep?.(monitor.root.position, true);
          }
          if (distance <= catchDistance) {
            origin.copy(monitor.root.position).y += 1.25;
            contact = clearRay(origin, player) ? contact + clockDelta : 0;
            if (contact >= .24) beginCapture(null);
          } else contact = 0;
        } else {
          contact = 0;
          moveHunter(dt);
        }
      }
      if (!capture) round.advance(clockDelta);
      reportAt -= clockDelta;
      const result = round.state.result;
      if (reportAt <= 0 || result !== previousResult) {
        reportAt = .20;
        previousResult = result;
        report(player);
      }
      return state.phase === 'round';
    },
    dispose() {
      scene.remove(actors);
      monitor.dispose();
      panels.dispose();
    }
  };
}
