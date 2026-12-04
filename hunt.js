import {Group, Vector3} from 'three';
import {createHuntPanels} from './hunt-panels.js';
import {createHuntRound} from './hunt-round.js';
import {huntRules, panelCount} from './hunt-rules.js';

// Hall Monitor AI for the solo round, after the design doc «Режим — Охота Дежурного»:
// patrol → check a noise → chase → search the last known spot → patrol, plus a retreat
// when it has pressed the player for too long (the menace gauge of Alien: Isolation).
const activationDistance = huntRules.reach;
const catchDistance = .98;
const patrolSpeed = 1.65;
const checkSpeed = 2.4;
const chaseSpeed = 4.6;
const sightRange = 16;
const sightCone = Math.cos(50 * Math.PI / 180);   // 100° cone
const senseRange = 1.5;                           // notices a player brushing past from any side
const reaction = .5;
const loseAfter = 2;
const searchTime = 6;
const pressureRange = 12;
const pressureWindow = 40;
const pressureLimit = 25;
const retreatTime = [15, 20];
const arrows = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];

export function createHuntSession({scene, arena, layout, hit, onStatus, onStep, monitor, headStart, random = Math.random}) {
  const count = panelCount(1, layout?.length || arena.taskNodes.length);
  const tasks = layout?.length >= count ? layout.slice(0, count) : arena.taskNodes.slice(0, count);
  const round = createHuntRound({taskCount: tasks.length, headStart});
  const actors = new Group();
  monitor.root.position.copy(arena.hunterStart.position);
  actors.add(monitor.root);

  const panels = createHuntPanels(scene, tasks);
  const {stations} = panels;
  scene.add(actors);

  const origin = new Vector3(), target = new Vector3(), ray = new Vector3(), playerFeet = new Vector3();
  const facingVector = new Vector3();
  const patrol = [...tasks.map(task => arena.nearestNode(task.position)), arena.first, arena.hunterStart];
  let current = arena.hunterStart, destination = null, patrolIndex = 0, steps = 0;
  // The route to the current aim, reused cell by cell: the open school has thousands of cells.
  let path = [], pathAim = null;
  let mode = 'patrol', modeTime = 0, goal = null, lastSeen = null, unseen = 0, spotted = 0;
  let awareness = 0, contact = 0, visiblePlayer = false, retreatLeft = 0;
  let reportAt = 0, previousResult = '', facing = 0, sparkUntil = 0, sparkTask = -1;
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

  // Sound the player made: the monitor walks over to check unless it is busy chasing or retreating.
  function noise(position, radius) {
    if (round.state.phase !== 'round' || mode === 'chase' || mode === 'retreat') return false;
    if (monitor.root.position.distanceTo(position) > radius) return false;
    setMode('check', arena.nearestNode(position));
    return true;
  }

  function sees(player, distance) {
    if (distance <= senseRange) return true;
    if (distance > sightRange) return false;
    facingVector.set(-Math.sin(heading), 0, -Math.cos(heading));
    ray.set(playerFeet.x - monitor.root.position.x, 0, playerFeet.z - monitor.root.position.z).normalize();
    if (facingVector.dot(ray) < sightCone) return false;
    origin.copy(monitor.root.position).y += 1.46;
    return clearRay(origin, player);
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
    if (!destination) {
      const aim = nextGoal();
      if (aim !== pathAim || !path.length || !current.links?.includes(path[0])) {
        path = arena.route(current, aim);
        pathAim = aim;
      }
      destination = path.shift() ?? null;
      if (!destination) {
        if (goal && current === goal) goal = null;
        return;
      }
    }
    const position = monitor.root.position;
    const distance = position.distanceTo(destination.position);
    const angle = Math.atan2(position.x - destination.position.x, position.z - destination.position.z);
    const running = mode === 'chase';
    const step = Math.min(distance, speedFor() * dt);
    if (distance > .001) {
      // Routes were built with doors closed. Recheck a live segment before following it.
      origin.copy(position).y += .82;
      target.copy(destination.position).y += .82;
      if (!clearRay(origin, target)) {
        destination = null;
        pathAim = null;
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

  function think(dt, player, distance, speed) {
    awareness -= dt;
    if (awareness <= 0) {
      awareness = 1 / 8;
      visiblePlayer = sees(player, distance);
      if (mode !== 'retreat' && mode !== 'chase') {
        if (visiblePlayer) {
          spotted += 1 / 8;
          if (spotted >= reaction) {
            setMode('chase');
            spotted = 0;
          }
        } else {
          spotted = 0;
          if (speed >= 3.6 && distance <= huntRules.runNoise) noise(playerFeet, huntRules.runNoise);
        }
      }
      if (visiblePlayer) lastSeen = arena.nearestNode(playerFeet);
    }
    if (mode === 'chase') {
      unseen = visiblePlayer ? 0 : unseen + dt;
      goal = lastSeen;
      if (unseen >= loseAfter) setMode('search', lastSeen);
    } else if (mode === 'check' && goal && current === goal && !destination) {
      setMode('search', goal);
    } else if (mode === 'search') {
      // Look around the last known spot: step to a random neighbour now and then.
      if (!destination && current.links?.length && random() < dt * 1.5) goal = current.links[Math.floor(random() * current.links.length)];
      if (modeTime >= searchTime) setMode('patrol');
    } else if (mode === 'retreat' && (retreatLeft -= dt) <= 0) {
      pressure.length = 0;
      setMode('patrol');
    }
    if (mode !== 'retreat' && trackPressure(dt, distance) > pressureLimit) {
      retreatLeft = retreatTime[0] + random() * (retreatTime[1] - retreatTime[0]);
      setMode('retreat', farthestTask(playerFeet));
    }
  }

  return {
    contains: arena.contains,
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
      noise(station.box.position, huntRules.sparkNoise);
      return true;
    },
    repair(position, task) {
      if (round.state.phase !== 'round' || task !== nearbyStation(position, round.state)) return false;
      if (!round.complete(task)) return false;
      panels.update(round.state.done);
      report(position);
      return true;
    },
    update(dt, clockDelta, player, eye, speed, yaw = 0) {
      facing = yaw;
      const state = round.state;
      if (state.result) return false;
      let caught = false;
      sparkUntil = Math.max(0, sparkUntil - clockDelta);
      if (state.phase === 'round') {
        modeTime += clockDelta;
        playerFeet.copy(player).y -= eye;
        const distance = monitor.root.position.distanceTo(playerFeet);
        think(clockDelta, player, distance, speed);
        // When the target shares the last route node, close the remaining short distance.
        // Colocated nodes still need line of sight and a floor check to avoid tagging through walls.
        if (mode === 'chase' && distance < 3.4 && visiblePlayer && arena.clearStep(monitor.root.position, playerFeet)) {
          destination = null;
          const step = Math.min(distance, dt * chaseSpeed);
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
            caught = contact >= .24;
          } else contact = 0;
        } else {
          contact = 0;
          moveHunter(dt);
        }
      }
      round.advance(clockDelta, caught);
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
