import {Group, Vector3} from 'three';
import {createHuntPanels} from './hunt-panels.js';
import {createHuntRound} from './hunt-round.js';

const activationDistance = 1.75;
const catchDistance = .98;
const patrolSpeed = 1.65;
const chaseSpeed = 4.6;
const arrows = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];

export function createHuntSession({scene, arena, layout, hit, onStatus, onStep, monitor}) {
  const tasks = layout?.length === 3 ? layout : arena.taskNodes;
  const round = createHuntRound({taskCount: tasks.length});
  const actors = new Group();
  monitor.root.position.copy(arena.hunterStart.position);
  actors.add(monitor.root);

  const panels = createHuntPanels(scene, tasks);
  const {stations} = panels;
  scene.add(actors);

  const origin = new Vector3(), target = new Vector3(), ray = new Vector3(), playerFeet = new Vector3();
  const patrol = [...arena.taskNodes, arena.first, arena.hunterStart];
  let current = arena.hunterStart, destination = null, patrolIndex = 0, steps = 0;
  let memory = null, memoryTime = 0, awareness = 0, contact = 0, visiblePlayer = false;
  let reportAt = 0, previousResult = '', facing = 0;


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
    onStatus?.({...state, nearTask, stations: stationStatus, chasing: !state.result && visiblePlayer});
  }

  function moveHunter(dt) {
    if (!destination) {
      const goal = memory ?? patrol[patrolIndex];
      if (!memory && current === goal) patrolIndex = (patrolIndex + 1) % patrol.length;
      destination = arena.route(current, memory ?? patrol[patrolIndex])[0] ?? null;
    }
    if (!destination) return;
    const position = monitor.root.position;
    const distance = position.distanceTo(destination.position);
    const angle = Math.atan2(position.x - destination.position.x, position.z - destination.position.z);
    const step = Math.min(distance, (memory ? chaseSpeed : patrolSpeed) * dt);
    if (distance > .001) {
      // Routes were built with doors closed. Recheck a live segment before following it.
      origin.copy(position).y += .82;
      target.copy(destination.position).y += .82;
      if (!clearRay(origin, target)) {
        destination = null;
        return;
      }
      position.lerp(destination.position, step / distance);
      monitor.walk(dt, step, angle, Boolean(memory));
      steps += step;
      if (steps >= (memory ? .85 : .72)) {
        steps = 0;
        onStep?.(position, Boolean(memory));
      }
    }
    if (distance <= step + .001) {
      current = destination;
      destination = null;
    }
  }

  return {
    contains: arena.contains,
    get finished() { return Boolean(round.state.result); },
    actionAt(position) {
      const state = round.state;
      return state.phase === 'round' && nearbyStation(position, state) !== -1;
    },
    taskAt(position) {
      return round.state.phase === 'round' ? nearbyStation(position, round.state) : -1;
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
      if (state.phase === 'round') {
        playerFeet.copy(player).y -= eye;
        const distance = monitor.root.position.distanceTo(playerFeet);
        awareness -= clockDelta;
        if (awareness <= 0) {
          awareness = .16;
          origin.copy(monitor.root.position).y += 1.46;
          visiblePlayer = distance <= 15 && clearRay(origin, player);
          const heardPlayer = distance <= 8 && speed >= 3.6;
          if (visiblePlayer || heardPlayer) {
            memory = arena.nearestNode(playerFeet);
            memoryTime = 5;
          }
        }
        memoryTime -= clockDelta;
        if (memoryTime <= 0) memory = null;
        // When the target shares the last route node, close the remaining short distance.
        // Colocated nodes still need line of sight and a floor check to avoid tagging through walls.
        if (distance < 3.4 && visiblePlayer && arena.clearStep(monitor.root.position, playerFeet)) {
          destination = null;
          const step = Math.min(distance, dt * chaseSpeed);
          const angle = Math.atan2(monitor.root.position.x - playerFeet.x, monitor.root.position.z - playerFeet.z);
          if (distance > .001) monitor.root.position.lerp(playerFeet, step / distance);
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
