import assert from 'node:assert/strict';
import test from 'node:test';
import {Matrix4, Vector3} from 'three';
import {createRoomHub} from '../room-hub.js';
import {stationPulse, stationTask} from '../hunt-station.js';
import {createArenaRoomRules} from '../room-arena.js';
import {huntRules, panelCount, panelQuota, quotaFor} from '../hunt-rules.js';
import {huntObjective, solvesHuntObjective} from '../hunt-objectives.js';

const version = '4'.repeat(64);

// Same flat test arena as lan-room.test.js: nodes along z, panels at z 1.3 / 5.2 / 9.1,
// the monitor starts at x=4 behind a wall at x=2.
function huntRoom(layout, options) {
  let clock = 1000;
  const nodes = Array.from({length: 12}, (_, i) => ({position: new Vector3(0, 0, i * 1.3)}));
  const arena = {
    nodes, hunterStart: {position: new Vector3(4, 0, 0)},
    taskNodes: [nodes[1], nodes[4], nodes[7]], contains: (x, z) => Math.abs(x) < 20 && Math.abs(z) < 20,
  };
  function hit(point, direction, range) {
    if (direction.y === -1 && point.y <= range) return {point: new Vector3(point.x, 0, point.z)};
    const wall = (2 - point.x) / direction.x;
    return wall > 0 && wall < range ? {distance: wall} : null;
  }
  const hub = createRoomHub({mapVersion: version, modes: {hunt: createArenaRoomRules('hunt', arena, hit, layout, options)}, now: () => clock});
  function peer(code, custom = {}) {
    const frames = [];
    const socket = {readyState: 1, bufferedAmount: 0, send: payload => frames.push(JSON.parse(payload)), close() { this.readyState = 3; }};
    const send = (type, data) => hub.receive(socket, {type, round: 1, ...data});
    hub.receive(socket, {type: 'enter', mode: 'hunt', version, code, name: 'Игрок', ...custom});
    return {
      send, frames, socket, welcome: frames.find(frame => frame.type === 'welcome'),
      get snapshot() { return frames.findLast(frame => frame.type === 'snapshot'); },
      get error() { return frames.at(-1)?.error; },
    };
  }
  const context = {
    hub, peer,
    tick(ms = 50) { clock += ms; hub.tick(); },
    // Owner hunts in the first round; everybody gets ready and the prep runs out.
    start(players) {
      players[0].send('start');
      context.tick();
      for (const player of players) player.send('ready');
      context.tick();
      context.tick(huntRules.prepSeconds * 1000 + 10);
      assert.equal(players[0].snapshot.game.phase, 'round');
    },
    room: code => hub.rooms.get(code),
  };
  return context;
}

// Walk a student along z in steps the server accepts (1.3 m every 300 ms).
function walk(context, student, fromZ, toZ, x = 0) {
  for (let z = fromZ; Math.abs(z - toZ) > .01;) {
    z += Math.sign(toZ - z) * Math.min(1.3, Math.abs(toZ - z));
    context.tick(300);
    student.send('pose', {pose: [x, 0, Math.round(z * 1000) / 1000, 0]});
  }
  context.tick();
}

test('panel count, quota and the quota after students leave follow the design doc', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 7, 11, 20].map(n => panelCount(n)), [3, 4, 4, 5, 5, 6, 8, 8]);
  assert.equal(panelCount(11, 5), 5);
  assert.equal(panelQuota(3, 1), 3);
  assert.equal(panelQuota(4, 3), 4);
  assert.equal(panelQuota(5, 4), 4);
  assert.equal(quotaFor(4, 4, 4, 5), 4);
  assert.equal(quotaFor(4, 4, 3, 5), 3);
  assert.equal(quotaFor(4, 5, 2, 5), 3);
  assert.equal(quotaFor(3, 2, 1, 4), 3);
});

test('meeting the quota wins for the students at once', () => {
  const context = huntRoom();
  const owner = context.peer();
  const student = context.peer(owner.welcome.code);
  context.start([owner, student]);
  assert.equal(owner.snapshot.game.panels, 3);
  assert.equal(owner.snapshot.game.quota, 3);
  student.send('panel', {index: 0});
  walk(context, student, 1.3, 5.2);
  student.send('panel', {index: 1});
  walk(context, student, 5.2, 9.1);
  assert.equal(student.snapshot.game.phase, 'round');
  student.send('panel', {index: 2});
  context.tick();
  assert.equal(student.snapshot.game.phase, 'final');
  assert.equal(student.snapshot.game.winner, 'students');
});

test('a crowded room keeps the map limit and lets four students skip one panel', () => {
  const context = huntRoom();
  const owner = context.peer();
  const others = Array.from({length: 4}, () => context.peer(owner.welcome.code));
  context.start([owner, ...others]);
  assert.equal(owner.snapshot.game.panels, 3);
  assert.equal(owner.snapshot.game.quota, 2);
});

test('the lid stays open two seconds before the switches count, and a wrong order sparks for the monitor', () => {
  const context = huntRoom();
  const owner = context.peer();
  const student = context.peer(owner.welcome.code, {huntLid: true});
  context.start([owner, student]);
  student.send('panel', {index: 0});
  assert.equal(student.error, 'room-action');
  student.send('lid', {index: 1});
  assert.equal(student.error, 'room-action');
  student.send('lid', {index: 0});
  context.tick(1000);
  student.send('panel', {index: 0});
  assert.equal(student.error, 'room-action');
  student.send('spark', {index: 0});
  context.tick();
  assert.deepEqual(owner.snapshot.game.sparks, [0]);
  context.tick(huntRules.sparkMark * 1000 + 50);
  assert.deepEqual(owner.snapshot.game.sparks, []);
  student.send('panel', {index: 0});
  context.tick();
  assert.deepEqual(owner.snapshot.game.done, [0]);
});

test('the monitor walks at 3.6 m/s and only «Рывок» lets it move faster, then cools down', () => {
  const context = huntRoom();
  const owner = context.peer();
  const student = context.peer(owner.welcome.code);
  context.start([owner, student]);
  const pose = () => owner.snapshot.players.find(player => player.id === owner.welcome.id).pose;
  owner.send('pose', {pose: [4, 0, .1, 0]});
  context.tick(300);
  owner.send('pose', {pose: [4, 0, 1.7, 0]});
  context.tick();
  assert.deepEqual(pose(), [4, 0, .1, 0]);
  owner.send('rush');
  context.tick(250);
  owner.send('pose', {pose: [4, 0, 1.7, 0]});
  context.tick();
  assert.deepEqual(pose(), [4, 0, 1.7, 0]);
  assert.equal(owner.snapshot.game.rush, huntRules.rushCooldown);
  owner.send('rush');
  assert.equal(owner.error, 'room-action');
});

test('«Прислушаться» shows the monitor recent runners within 15 m, and nobody else', () => {
  const context = huntRoom();
  const owner = context.peer();
  const student = context.peer(owner.welcome.code);
  context.start([owner, student]);
  walk(context, student, 1.3, 3.9);
  owner.send('listen');
  context.tick();
  assert.equal(owner.snapshot.game.heard.length, 1);
  assert.equal(student.snapshot.game.heard, undefined);
  owner.send('listen');
  assert.equal(owner.error, 'room-action');
  context.tick(huntRules.listenReveal * 1000 + 50);
  assert.equal(owner.snapshot.game.heard, undefined);
});

test('a caught student can light up the monitor for the living every 20 s (D-003)', () => {
  const context = huntRoom();
  const owner = context.peer();
  const caught = context.peer(owner.welcome.code);
  const living = context.peer(owner.welcome.code);
  context.start([owner, caught, living]);
  caught.send('mark');
  assert.equal(caught.error, 'room-action');
  context.room(owner.welcome.code).game.caught.add(caught.welcome.id);
  caught.send('mark');
  context.tick();
  const monitorPose = living.snapshot.players.find(player => player.id === owner.welcome.id).pose;
  assert.deepEqual(living.snapshot.game.marked, monitorPose);
  assert.equal(owner.snapshot.game.marked, undefined);
  assert.equal(caught.snapshot.game.mark, huntRules.markCooldown);
  caught.send('mark');
  assert.equal(caught.error, 'room-action');
  context.tick(huntRules.markSeconds * 1000 + 50);
  assert.equal(living.snapshot.game.marked, undefined);
});

test('with «Первый пойманный водит» the first caught student hunts next instead of the queue', () => {
  for (const firstCaughtLeads of [false, true]) {
    const context = huntRoom();
    const owner = context.peer(undefined, {firstCaughtLeads});
    const second = context.peer(owner.welcome.code);
    const third = context.peer(owner.welcome.code);
    context.start([owner, second, third]);
    context.room(owner.welcome.code).game.firstCaught = third.welcome.id;
    context.tick(huntRules.roundSeconds * 1000 + 50);
    assert.equal(owner.snapshot.game.winner, 'monster');
    owner.send('start', {round: 1});
    context.tick();
    const next = firstCaughtLeads ? third : second;
    assert.equal(next.snapshot.game.role, 'monitor');
  }
});

test('Listen records only accepted footsteps, not a pose rejected by the wall', () => {
  const context = huntRoom();
  const owner = context.peer();
  const student = context.peer(owner.welcome.code);
  context.start([owner, student]);
  const internal = context.room(owner.welcome.code).players.get(student.welcome.id);
  const now = internal.pose.slice();
  for (const x of [.7, 1.5]) {
    context.tick(300);
    student.send('pose', {pose: [x, ...now.slice(1)]});
    assert.equal(internal.pose[0], x);
  }
  context.tick(250);
  student.send('pose', {pose: [2.5, ...now.slice(1)]}); // within movement budget, but across the wall
  assert.equal(internal.pose[0], 1.5);
  owner.send('listen');
  context.tick();
  assert.deepEqual(owner.snapshot.game.heard, []);
  assert.equal(student.snapshot.game.heard, undefined);
});

test('Listen gives the Warden the confirmed door location, not the student position', () => {
  // The synthetic student spawns at z=1.3 m. Test the sound of a real
  // accepted swing; leaving the hinge 30 cm away swept through their capsule.
  const center = [.15, 1, 2.1];
  const context = huntRoom({doors: [{key: 'door.test', center,
    matrix: new Matrix4().makeTranslation(...center).toArray(), min: [-.5, -1, -.04], max: [.5, 1, .04]}]});
  const owner = context.peer();
  const student = context.peer(owner.welcome.code);
  context.start([owner, student]);
  student.send('door', {key: 'door.test', side: 1});
  const internal = context.room(owner.welcome.code).players.get(student.welcome.id);
  assert.deepEqual(internal.noisePos, center, 'the accepted door produces the cue');
  context.tick(300);
  student.send('pose', {pose: [0, 0, .95, 0]});
  assert.equal(internal.pose[2], .95);
  owner.send('listen');
  context.tick();
  assert.deepEqual(owner.snapshot.game.heard, [center]);
  assert.equal(student.snapshot.game.heard, undefined);
});

test('Hunt grants a private fixed lid assist only from an eligible teammate at the start', () => {
  const context = huntRoom();
  const owner = context.peer();
  const worker = context.peer(owner.welcome.code, {huntLid: true});
  const helper = context.peer(owner.welcome.code);
  context.start([owner, worker, helper]);
  const room = context.room(owner.welcome.code);
  const state = room.players.get(helper.welcome.id);
  assert.ok(state.pose);
  state.pose = [0, 0, 1.3, 0];
  worker.send('lid', {index: 0});
  context.tick(100);
  assert.deepEqual(worker.snapshot.game.lidHold, {index: 0, seconds: 1});
  assert.equal(helper.snapshot.game.lidHold, undefined);
  assert.equal(owner.snapshot.game.lidHold, undefined);
  // The helper can leave after opening work starts.
  state.pose = [0, 0, 5.2, 0];
  context.tick(1000);
  worker.send('panel', {index: 0});
  context.tick(250);
  assert.deepEqual(worker.snapshot.game.done, [0]);
  assert.equal(worker.snapshot.game.lidHold, undefined);

  const active = room.players.get(worker.welcome.id);
  active.pose = [0, 0, 5.2, 0];
  room.game.fallen.set(helper.welcome.id, {feet: state.pose.slice(0, 3)});
  worker.send('lid', {index: 1});
  context.tick(100);
  assert.deepEqual(worker.snapshot.game.lidHold, {index: 1, seconds: 2});
  context.tick(1000);
  worker.send('panel', {index: 1});
  assert.equal(worker.error, 'room-action');
  context.tick(1000);
  worker.send('panel', {index: 1});
  context.tick(50);
  assert.deepEqual(worker.snapshot.game.done, [0, 1]);
});

test('a mixed-capability Hunt retains legacy switches; a current room validates the seeded circuit objective', () => {
  const legacy = huntRoom();
  const owner = legacy.peer();
  const older = legacy.peer(owner.welcome.code, {panelRepair: true, huntLid: true});
  legacy.start([owner, older]);
  assert.equal(older.snapshot.game.huntTaskSet, undefined);

  const current = huntRoom();
  const warden = current.peer();
  const student = current.peer(warden.welcome.code, {panelRepair: true, huntLid: true, huntTasks: true});
  current.start([warden, student]);
  assert.equal(student.snapshot.game.huntTaskSet, 1);
  const task = huntObjective(1, 0);
  assert.equal(task.kind, 'balance');
  student.send('lid', {index: 0});
  current.tick(2050);
  student.send('panel', {index: 0, switches: []});
  assert.equal(student.error, 'room-action');
  current.tick(250);
  const candidates = [[1], [2], [3], [1, 2], [1, 3], [2, 3], [1, 2, 3]];
  student.send('panel', {index: 0, switches: candidates.find(input => solvesHuntObjective(task, input))});
  current.tick(50);
  assert.deepEqual(student.snapshot.game.done, [0]);
});

test('a verified opened lid can be handed to any eligible student, without duplicate credit or rematch carryover', () => {
  const context = huntRoom();
  const owner = context.peer();
  const caps = {huntLid: true, panelRepair: true, huntTasks: true};
  const opener = context.peer(owner.welcome.code, caps);
  const repairer = context.peer(owner.welcome.code, caps);
  context.start([owner, opener, repairer]);
  const room = context.room(owner.welcome.code);
  const resting = room.players.get(repairer.welcome.id);
  resting.pose = [0, 0, 5.2, 0];
  opener.send('lid', {index: 0});
  opener.send('lid-ready', {index: 0});
  assert.equal(opener.error, 'room-action');
  opener.send('lid-cancel', {index: 0});
  context.tick(2050);
  opener.send('lid-ready', {index: 0});
  assert.equal(opener.error, 'room-action');
  opener.send('lid', {index: 0});
  context.tick(2050);
  opener.send('lid-ready', {index: 0});
  context.tick(50);
  assert.deepEqual(repairer.snapshot.game.openLids, [0]);
  assert.equal(owner.snapshot.game.openLids, undefined);
  const moving = room.players.get(opener.welcome.id);
  moving.pose = [0, 0, 5.2, 0];
  resting.pose = [0, 0, 1.3, 0];
  const task = huntObjective(1, 0);
  const candidates = [[1], [2], [3], [1, 2], [1, 3], [2, 3], [1, 2, 3]];
  const switches = candidates.find(input => solvesHuntObjective(task, input));
  repairer.send('panel', {index: 0, switches});
  context.tick(250);
  assert.deepEqual(repairer.snapshot.game.done, [0]);
  assert.deepEqual(repairer.snapshot.game.openLids, []);
  repairer.send('panel', {index: 0, switches});
  assert.equal(repairer.error, 'room-action');
  context.tick(huntRules.roundSeconds * 1000 + 50);
  owner.send('start', {round: 1});
  context.tick();
  assert.equal(room.game.round, 2);
  assert.equal(room.game.huntOpenLids.size, 0);
});

test('Listen reports a verified thrown-prop landing, not thrower location or a flying object', () => {
  const context = huntRoom();
  const owner = context.peer();
  const student = context.peer(owner.welcome.code);
  context.start([owner, student]);
  const id = 'tennis-test';
  const pose = [0, 1.25, 1.9, 0, 0, 0, 1];
  student.send('item', {index: 0, id, pose, action: 'grab'});
  student.send('item', {index: 0, id, pose, action: 'throw', velocity: [2.6, 1, 0]});
  const {game} = context.room(owner.welcome.code);
  assert.equal(game.items.get(id).state, 'flying');
  assert.equal(game.impacts.length, 0);
  for (let i = 0; i < 20 && game.items.get(id).state === 'flying'; i++) context.tick(50);
  const item = game.items.get(id);
  assert.equal(item.state, 'idle');
  assert.equal(game.impacts.length, 1);
  assert.notDeepEqual(item.p, [0, 0, 1.3]);
  owner.send('listen');
  context.tick();
  assert.deepEqual(owner.snapshot.game.heard, [item.p]);
  assert.equal(student.snapshot.game.heard, undefined);
  context.tick(huntRules.listenCooldown * 1000 + 50);
  owner.send('listen');
  context.tick();
  assert.deepEqual(owner.snapshot.game.heard, []);
});

test('Listen loses distant footsteps behind a wall while keeping nearer distractions', () => {
  const context = huntRoom();
  const host = context.peer();
  const student = context.peer(host.welcome.code);
  context.start([host,student]);
  walk(context,student,1.3,11.7);
  const room = context.room(host.welcome.code);
  assert.equal(room.players.get(student.welcome.id).noisePos[2],11.7);
  host.send('listen');
  context.tick();
  assert.deepEqual(host.snapshot.game.heard,[]);
});

const stepCaps = {huntLid:true, panelRepair:true, huntTasks:true, huntSteps:true};

function openShared(context, student, index = 0) {
  student.send('lid', {index});
  context.tick(2050);
  student.send('lid-ready', {index});
  context.tick(50);
  assert.deepEqual(student.snapshot.game.openLids, [index]);
}

function finishStation(context, student, index) {
  const {seed, sync} = student.snapshot.game.huntSteps;
  let moves = 0;
  while (!student.snapshot.game.done.includes(index) && moves++ < 14) {
    const state = student.snapshot.game.huntSteps.states[index];
    const task = stationTask(seed, index, state.stage, null, sync);
    let input;
    if (task.kind === 'sync') {
      const at = state.readyAt + (state.inputs.length ? 3100 : 900);
      context.tick(Math.max(1, at - student.snapshot.serverTime));
      const {left} = stationPulse(task, state, at);
      student.send('panel', {index, input:left, revision:state.revision});
      context.tick(50);
      continue;
    }
    if (task.kind === 'sequence') input = task.sequence[state.inputs.length];
    else if (task.kind === 'diagnose') input = task.choices.findIndex(row => row.join() === task.sample.slice().reverse().join()) + 1;
    else {
      const moves = [[1],[2],[3],[1,2],[1,3],[2,3],[1,2,3]];
      input = moves.find(presses => solvesHuntObjective(task, [...state.inputs, ...presses]))[0];
    }
    context.tick(Math.max(1, state.readyAt - student.snapshot.serverTime));
    student.send('panel', {index, input, revision: state.revision});
    context.tick(50);
  }
  assert.equal(student.snapshot.game.done.includes(index), true);
}

test('opt-in Hunt stations are not negotiated with legacy clients, the public contract or incompatible rejoins', () => {
  for (const enabled of [false, true]) {
    const context = huntRoom(undefined, {playtestStations:enabled});
    const monitor = context.peer();
    const guest = context.peer(monitor.welcome.code, stepCaps);
    const old = context.peer(monitor.welcome.code, {...stepCaps, huntSteps: enabled ? false : true});
    context.start([monitor, guest, old]);
    assert.equal(guest.snapshot.game.huntSteps, undefined);
    assert.equal(guest.snapshot.game.huntTaskSet, 1);
  }
  const context = huntRoom(undefined, {playtestStations:true});
  const monitor = context.peer();
  const guest = context.peer(monitor.welcome.code, stepCaps);
  context.start([monitor, guest]);
  const old = context.peer(monitor.welcome.code, {...stepCaps, huntSteps:false, ticket:guest.welcome.ticket});
  assert.equal(old.error, 'room-in-progress');
  assert.equal(guest.socket.readyState, 1);
});

test('panel progression is shared, each revision wins once, and handoff survives a disconnect', () => {
  const context = huntRoom(undefined, {playtestStations:true});
  const monitor = context.peer();
  const code = monitor.welcome.code;
  const a = context.peer(code, stepCaps);
  const b = context.peer(code, stepCaps);
  context.start([monitor, a, b]);
  const room = context.room(code);
  const panel = (player, revision, input, extra = {}) => player.send('panel', {index:0, revision, input, ...extra});
  panel(a, 0, 1);
  assert.equal(a.error, 'room-action');
  openShared(context, a);
  assert.equal(monitor.snapshot.game.huntSteps, undefined);
  const {seed} = a.snapshot.game.huntSteps;
  const task = stationTask(seed, 0);
  const input = task.kind === 'sequence' ? task.sequence[0] : task.kind === 'balance' ? 1 :
    task.choices.findIndex(row => row.join() === task.sample.slice().reverse().join()) + 1;
  context.tick(2600);
  panel(monitor, 0, input);
  assert.equal(monitor.error, 'room-action');
  panel(a, 0, input, {switches:[1,2,3]});
  assert.equal(a.error, 'room-action');
  panel(a, 0, 4);
  assert.equal(a.error, 'room-action');
  panel(a, 0, input);
  panel(b, 0, input);
  assert.equal(b.error, 'room-action');
  panel(a, 1, input);
  assert.equal(a.error, 'room-action');
  context.tick(50);
  assert.equal(a.snapshot.game.huntSteps.states[0].revision, 1);
  assert.deepEqual(b.snapshot.game.huntSteps, a.snapshot.game.huntSteps);
  assert.equal(room.game.done.size, 0);
  context.hub.drop(a.socket);
  context.tick(2600);
  panel(b, 0, input);
  assert.equal(b.error, 'room-action');
  const rejoined = context.peer(code, {...stepCaps, ticket:a.welcome.ticket});
  context.tick();
  assert.equal(rejoined.snapshot.game.huntSteps.states[0].revision, 1);
  walk(context, rejoined, 1.3, 5.2);
  panel(rejoined, 1, input);
  assert.equal(rejoined.error, 'room-action');
  finishStation(context, b, 0);
  assert.deepEqual(rejoined.snapshot.game.done, [0]);
  assert.deepEqual(b.snapshot.game.huntSteps.states, {});
  assert.deepEqual(b.snapshot.game.openLids, []);
  panel(b, 1, input);
  assert.equal(b.error, 'room-action');
});

test('the room resolves every task, sparks once for a wrong choice, and clears progress on rematch', () => {
  const context = huntRoom(undefined, {playtestStations:true});
  const monitor = context.peer(undefined, stepCaps);
  const student = context.peer(monitor.welcome.code, stepCaps);
  context.start([monitor, student]);
  const {seed} = student.snapshot.game.huntSteps;
  let spot = 1.3;
  for (const [index,z] of [1.3,5.2,9.1].entries()) {
    walk(context, student, spot, z);
    spot = z;
    openShared(context, student, index);
    const task = stationTask(seed, index);
    if (task.kind === 'diagnose') {
      const input = task.choices.findIndex(row => row.join() !== task.sample.slice().reverse().join()) + 1;
      const move = {index, input, revision:0};
      student.send('spark', {index});
      assert.equal(student.error, 'room-action');
      student.send('panel', move);
      student.send('panel', move);
      context.tick();
      assert.deepEqual(monitor.snapshot.game.sparks, [index]);
      assert.equal(student.snapshot.game.huntSteps.states[index].miss, true);
    }
    finishStation(context, student, index);
  }
  assert.equal(student.snapshot.game.phase, 'final');
  assert.equal(student.snapshot.game.winner, 'students');
  student.send('panel', {index:1,revision:0,input:1});
  assert.equal(student.error, 'room-action');
  monitor.send('start');
  context.tick();
  const game = context.room(monitor.welcome.code).game;
  assert.equal(game.round, 2);
  assert.notEqual(game.huntSteps.seed, seed);
  assert.deepEqual(game.huntSteps.states, {});
  assert.equal(game.huntOpenLids.size, 0);
});

test('unconfirmed lid holds do not survive socket replacement, disconnect or a fall', () => {
  const context = huntRoom(undefined, {playtestStations:true});
  const monitor = context.peer();
  const code = monitor.welcome.code;
  let student = context.peer(code, stepCaps);
  context.start([monitor, student]);
  const id = student.welcome.id;
  const player = context.room(code).players.get(id);
  for (const action of ['replace','disconnect','fall']) {
    student.send('lid', {index:0});
    assert.equal(player.lid.index, 0);
    if (action === 'disconnect') context.hub.drop(student.socket);
    if (action === 'fall') student.send('fall');
    else student = context.peer(code, {...stepCaps, ticket:student.welcome.ticket});
    assert.equal(player.lid, null);
    context.tick(2050);
    student.send('lid-ready', {index:0});
    assert.equal(student.error, 'room-action');
    assert.equal(context.room(code).game.huntOpenLids.size, 0);
  }
});

test('Hunt rejects post-deadline panel input before the next simulation tick (legacy and staged)', () => {
  for (const playtestStations of [true,false]) {
    const context = huntRoom(undefined, {playtestStations});
    const monitor = context.peer();
    const student = context.peer(monitor.welcome.code, playtestStations ? stepCaps : {});
    context.start([monitor, student]);
    if (playtestStations) openShared(context, student);
    const game = context.room(monitor.welcome.code).game;
    game.until = student.snapshot.serverTime;
    student.send('panel', {index:0,input:1,revision:0});
    assert.equal(student.error, 'room-action');
    assert.equal(game.done.size,0);
    if (playtestStations) assert.equal(game.huntSteps.states[0].revision, 0);
    context.tick();
    assert.equal(student.snapshot.game.winner, 'monster');
  }
});

test('Step capability alone cannot opt an unsupported student into Hunt stations', () => {
  for (const missing of ['huntLid', 'panelRepair', 'huntTasks']) {
    const context = huntRoom(undefined, {playtestStations:true});
    const monitor = context.peer();
    const student = context.peer(monitor.welcome.code, {...stepCaps, [missing]:false});
    context.start([monitor, student]);
    assert.equal(student.snapshot.game.huntSteps, undefined);
    assert.equal(student.snapshot.game.huntTaskSet, undefined);
  }
});

test('a full room with matching clocks completes Sync; older steps clients still get their own game', () => {
  const caps = {...stepCaps, huntSync: true};
  const context = huntRoom(undefined, {playtestStations: true});
  const monitor = context.peer();
  const code = monitor.welcome.code;
  const student = context.peer(code, caps);
  context.start([monitor, student]);
  assert.equal(student.snapshot.game.huntSteps.sync, true);
  assert.equal(monitor.snapshot.game.huntSteps, undefined);
  const old = context.peer(code, {...stepCaps, ticket: student.welcome.ticket});
  assert.equal(old.error, 'room-in-progress');
  assert.equal(student.socket.readyState, 1);
  let previous = 1.3;
  for (const [index, z] of [1.3, 5.2, 9.1].entries()) {
    walk(context, student, previous, z);
    previous = z;
    openShared(context, student, index);
    finishStation(context, student, index);
  }
  assert.equal(student.snapshot.game.winner, 'students');
  const mixed = huntRoom(undefined, {playtestStations:true});
  const owner = mixed.peer(), a = mixed.peer(owner.welcome.code, caps), b = mixed.peer(owner.welcome.code, stepCaps);
  mixed.start([owner, a, b]);
  assert.ok(a.snapshot.game.huntSteps);
  assert.equal(a.snapshot.game.huntSteps.sync, undefined);
});
