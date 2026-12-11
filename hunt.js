import {Group, Vector3} from 'three';
import {createHuntPanels} from './hunt-panels.js';
import {createHuntRound} from './hunt-round.js';
import {huntRules, panelCount} from './hunt-rules.js';
import {canHearHuntNoise} from './hunt-perception.js';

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
const reaction = .5;
const loseAfter = 3;
const searchTime = 5;
const pressureRange = 12;
const pressureWindow = 40;
const pressureLimit = 25;
const retreatTime = [15, 20];
const arrows = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];

export function createHuntSession({scene, arena, layout, hit, onStatus, onStep, monitor, headStart, onCapture, reducedCapture = () => false, random = Math.random}) {
  const count = panelCount(1, layout?.length || arena.taskNodes.length);
  const tasks = layout?.length >= count ? layout.slice(0, count) : arena.taskNodes.slice(0, count);
  const objectiveSeed = Math.floor(random() * 0x100000);
  const round = createHuntRound({taskCount: tasks.length, headStart});
  const actors = new Group();
  monitor.root.position.copy(arena.hunterStart.position);
  actors.add(monitor.root);

  const panels = createHuntPanels(scene, tasks);
  const {stations} = panels;
  scene.add(actors);

  const origin = new Vector3(), target = new Vector3(), ray = new Vector3(), playerFeet = new Vector3();
  const facingVector = new Vector3();
  const soundFrom = new Vector3(), soundTo = new Vector3();
  const acousticTarget = new Vector3();
  let heard = null, nextRunNoise = 0, searchVisited = new Set(), routeCooldown = 0;
  const patrol = [...tasks.map(task => arena.nearestNode(task.position)), arena.first, arena.hunterStart];
  let current = arena.hunterStart, destination = null, patrolIndex = 0, steps = 0;
  let mode = 'patrol', modeTime = 0, goal = null, lastSeen = null, unseen = 0, spotted = 0;
  let awareness = 0, contact = 0, visiblePlayer = false, retreatLeft = 0;
  let reportAt = 0, previousResult = '', facing = 0, sparkUntil = 0, sparkTask = -1;
  let watchedCover, capture;
  let heading = 0;   // where the monitor looks: the direction it last moved in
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
      routeCooldown = 0;
      if (next === 'chase') unseen = 0;
      if (next === 'search') searchVisited = new Set([node ?? current]);
    }
    goal = node;
  }

  function report(position) {
    const state = round.state;
    const nearTask = state.phase === 'round' ? nearbyStation(position, state) : -1;
    const from = arena.nearestNode(position);
    const stationStatus = stations.map(({box}, index) => {
      const done = state.done.includes(index);
      let arrow = '';
      if (!done && index !== nearTask && !state.result) {
        const next = tasks[index].mounted ? box.position : arena.route(from, tasks[index])[0]?.position ?? box.position;
        const bearing = Math.atan2(next.x - position.x, position.z - next.z) + facing;
        const sector = Math.round(bearing / (Math.PI / 4)) % arrows.length;
        arrow = arrows[(sector + arrows.length) % arrows.length];
      }
      return {index, distance: Math.round(box.position.distanceTo(position)), arrow, done};
    });
    onStatus?.({
      ...state, nearTask, stations: stationStatus, chasing: !state.result && mode === 'chase',
      spark: sparkUntil > 0 ? sparkTask : -1,
    });
  }

  function noise(position, radius, floorRelative = true) {
    if (round.state.phase !== 'round' || mode === 'retreat' || capture) return false;
    const listener = monitor.root.position;
    // Graph points are at floor level; lift the ray to acoustic height while
    // preserving the actual event elevation for a mounted panel or impact.
    const source = floorRelative ? position : acousticTarget.copy(position).addScaledVector(up, -1.05);
    if (!canHearHuntNoise({arena, listener, source, radius, clearSegment(from, to) {
      soundFrom.copy(from).y += 1.05;
      soundTo.copy(to).y += 1.05;
      return clearRay(soundFrom, soundTo);
    }})) return false;
    // Copy a fixed clue; it does not follow the source and never overrides a visible target.
    heard = {node: arena.nearestNode(source), ttl: 5};
    if (mode !== 'chase' && (mode !== 'check' || goal !== heard.node)) setMode('check', heard.node);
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
    heard = null;
    lastSeen = arena.nearestNode(spot.entry.clone().addScaledVector(up, -1.62));
    setMode('chase', lastSeen);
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
    return mode === 'chase' ? chaseSpeed : mode === 'check' || mode === 'retreat' ? checkSpeed : patrolSpeed;
  }

  function nextGoal() {
    if (goal) return goal;
    const node = patrol[patrolIndex];
    if (current === node) {
      patrolIndex = (patrolIndex + 1) % patrol.length;
      return patrol[patrolIndex];
    }
    return node;
  }

  function moveHunter(dt) {
    const position = monitor.root.position;
    routeCooldown -= dt;
    if (!destination) {
      if (routeCooldown > 0) return;
      const aim = nextGoal();
      destination = arena.route(current, aim)[0] ?? null;
      // The static plan is cheap and remains the normal path. Only a live
      // obstruction at the first edge warrants probing a bounded local detour.
      if (destination && !arena.clearStep(position, destination.position)) {
        const blocked = destination;
        let probes = 96;
        const around = arena.route(current, aim, (from, to) => {
          if (from !== current) return true;
          return to !== blocked && probes-- > 0 && arena.clearStep(position, to.position);
        });
        destination = around[0] ?? null;
      }
      if (!destination && aim !== current) routeCooldown = .25;
      if (!destination) {
        if (goal && current === goal && mode !== 'search' && mode !== 'check') goal = null;
        return;
      }
    }
    const distance = position.distanceTo(destination.position);
    const angle = Math.atan2(position.x - destination.position.x, position.z - destination.position.z);
    const running = mode === 'chase';
    const step = Math.min(distance, speedFor() * dt);
    if (distance > .001) {
      // Routes were built with doors closed. Recheck a live segment before following it.
      origin.copy(position).y += .82;
      target.copy(destination.position).y += .82;
      if (!clearRay(origin, target) || !arena.clearStep(position, destination.position)) {
        destination = null;
        routeCooldown = .25;
        return;
      }
      position.lerp(destination.position, step / distance);
      heading = angle;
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
    }
  }

  function farthestTask(from) {
    let best = arena.hunterStart, far = -1;
    for (const task of tasks) {
      const node = arena.nearestNode(task.position);
      const distance = node.position.distanceToSquared(from);
      if (distance > far) {
        far = distance;
        best = node;
      }
    }
    return best;
  }

  function trackPressure(dt, distance) {
    pressure.push([dt, distance <= pressureRange || mode === 'chase']);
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
    if (heard && (heard.ttl -= dt) <= 0) heard = null;
    nextRunNoise -= dt;
    awareness -= dt;
    if (awareness <= 0) {
      awareness = 1 / 8;
      visiblePlayer = !hidden && sees(player, distance);
      if (visiblePlayer) {
        // A direct sighting supersedes any earlier anonymous sound. A cue
        // heard after this sample can still explain a new investigation.
        heard = null;
        lastSeen = arena.nearestNode(playerFeet);
      }
      if (mode !== 'retreat' && mode !== 'chase') {
        if (visiblePlayer) {
          spotted += 1 / 8;
          if (spotted >= reaction) {
            setMode('chase', lastSeen);
            spotted = 0;
          }
        } else spotted = 0;
      }
      if (!visiblePlayer && !hidden && speed >= 3.6 && nextRunNoise <= 0
          && distance <= huntRules.runNoise) {
        nextRunNoise = .32;
        noise(playerFeet, huntRules.runNoise);
      }
    }
    if (mode === 'chase') {
      unseen = visiblePlayer ? 0 : unseen + dt;
      goal = lastSeen;
      if (unseen >= loseAfter) {
        if (heard && heard.node !== lastSeen) setMode('check', heard.node);
        else setMode('search', lastSeen);
      }
    } else if (mode === 'check') {
      if (!heard) setMode('patrol');
      else if (goal && current === goal && !destination) {
        heard = null;
        setMode('search', goal);
      }
    } else if (mode === 'search') {
      // Visit distinct local exits after reaching the clue; never use the concealed player position.
      if (!destination && (!goal || current === goal)) {
        const options = (current.links ?? []).filter(node => !searchVisited.has(node)
          && arena.clearStep(current.position, node.position));
        if (options.length && searchVisited.size < 4) {
          goal = options[Math.min(options.length - 1, Math.floor(random() * options.length))];
          searchVisited.add(goal);
        } else {
          // On a dead end look around in place instead of heading to a patrol node immediately.
          goal = current;
          heading += dt * 1.1;
          monitor.walk(dt, 0, heading, false);
        }
      }
      if (modeTime >= searchTime) setMode('patrol');
    } else if (mode === 'retreat' && (retreatLeft -= dt) <= 0) {
      pressure.length = 0;
      setMode('patrol');
    }
    // A concealed player cannot affect pressure or the retreat route.
    const observedDistance = visiblePlayer ? distance : Infinity;
    if (mode !== 'retreat' && trackPressure(dt, observedDistance) > pressureLimit) {
      retreatLeft = retreatTime[0] + random() * (retreatTime[1] - retreatTime[0]);
      setMode('retreat', farthestTask(lastSeen?.position ?? monitor.root.position));
    }
  }

  return {
    contains: arena.contains,
    objectiveSeed,
    get monitor() { return monitor.root; },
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
    noise,
    // A wrong switch order: the panel sparks, the monitor hears it from far away.
    spark(task) {
      const station = stations[task];
      if (!station || round.state.phase !== 'round') return false;
      sparkTask = task;
      sparkUntil = huntRules.sparkMark;
      noise(station.box.position, huntRules.sparkNoise, false);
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
        playerFeet.copy(player).y -= eye;
        const distance = monitor.root.position.distanceTo(playerFeet);
        if (watchedCover) {
          const spot = watchedCover;
          origin.copy(monitor.root.position).y += 1.32;
          if (hidden && origin.distanceTo(spot.entry) <= .85 && clearRay(origin, spot.entry)) beginCapture(spot);
          else {
            target.copy(spot.entry).y -= 1.62;
            if (monitor.root.position.distanceTo(target) < 2.2 && arena.clearStep(monitor.root.position, target)) {
              const distance = monitor.root.position.distanceTo(target);
              const angle = Math.atan2(monitor.root.position.x - target.x, monitor.root.position.z - target.z);
              const step = Math.min(Math.max(0, distance - .38), dt * chaseSpeed);
              if (distance > .001) monitor.root.position.lerp(target, step / distance);
              monitor.walk(dt, step, angle, true);
            } else moveHunter(dt);
          }
          if (!capture) round.advance(clockDelta);
          reportAt -= clockDelta;
          if (reportAt <= 0 || round.state.result) { reportAt = .20; report(player); }
          return true;
        }
        if (hidden || entering) visiblePlayer = false;
        think(clockDelta, player, distance, speed, hidden || entering);
        // When the target shares the last route node, close the remaining short distance.
        // Colocated nodes still need line of sight and a floor check to avoid tagging through walls.
        if (mode === 'chase' && distance < 3.4 && visiblePlayer && sees(player, distance) && arena.clearStep(monitor.root.position, playerFeet)) {
          destination = null;
          const step = Math.min(Math.max(0, distance - .55), dt * chaseSpeed);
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
