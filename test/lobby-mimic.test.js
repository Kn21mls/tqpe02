import assert from 'node:assert/strict';
import test from 'node:test';
import {Group, Scene, Vector3} from 'three';
import {createArenaRoomRules} from '../room-arena.js';
import {createRoomHub} from '../room-hub.js';
import {createSnapshotReader, compactSnapshots, poseAirborne, poseCrouched} from '../room-snapshots.js';
import {createMimicActor} from '../mimic-actor.js';
import {mimicDelayMs, mimicDurationMs, mimicWalkMeters, readMimicCue} from '../mimic-cue.js';

const version = 'd'.repeat(64);
const point = (x, z) => ({position: new Vector3(x, 0, z)});

function fixture({mode = 'chaos', enabled = true, roll = 0,
  nodes = [point(0, 0), point(0, 3), point(1, 5), point(4, 4)], extraCovers = []} = {}) {
  let now = 1000, draws = 0, wall = null;
  const hit = (origin, direction, range) => {
    if (direction.y === -1 && origin.y <= range) return {point: new Vector3(origin.x, 0, origin.z)};
    if (wall == null) return null;
    const along = (wall - origin.x) / direction.x;
    return along > 0 && along < range ? {distance: along} : null;
  };
  const arena = {nodes, hunterStart: point(0, 8), taskNodes: nodes.slice(0, 3), contains: () => true};
  const layout = {covers: [{id: 'locker.demo', entry: [0, 1.62, 3], threshold: [0, 1.62, 3.25]}, ...extraCovers], doors: []};
  const rules = createArenaRoomRules(mode, arena, hit, layout, {playtestMimic: enabled, mimicRandom: () => { draws++; return roll; }});
  const hub = createRoomHub({mapVersion: version, modes: {[mode]: rules}, now: () => now});
  function peer(code, format) {
    const frames = [], read = createSnapshotReader();
    const socket = {readyState: 1, bufferedAmount: 0, send(raw) {
      const value = JSON.parse(raw);
      frames.push(value.type === 'snapshot' ? read(value) : value);
    }};
    const send = (type, value) => hub.receive(socket, {type, ...value});
    send('enter', {name: 'PrivateName', mode, version, code, format});
    return {
      send, welcome: frames[0], get snapshot() { return frames.findLast(frame => frame.type === 'snapshot'); },
      get mimics() { return frames.flatMap(frame => frame?.game?.mimic ?? []); },
      leave() { hub.drop(socket); },
    };
  }
  const witness = peer(undefined, compactSnapshots);
  const source = peer(witness.welcome.code, undefined);
  const other = peer(witness.welcome.code, compactSnapshots);
  const room = hub.rooms.get(witness.welcome.code);
  witness.send('pose', {pose: [0, 0, 0, Math.PI]});
  source.send('pose', {pose: [0, 0, 3, 0]});
  other.send('pose', {pose: [1, 0, 5, Math.PI]});
  const tick = (ms = 500) => { now += ms; hub.tick(); };
  tick(0);
  const emote = (id = 'wave') => { source.send('emote', {round: 0, emote: id, text: 'private chat', nickname: 'PrivateName', mic: 'never'}); tick(); };
  return {witness, source, other, room, tick, emote, get time() { return now; }, get draws() { return draws; },
    obstruction(at) { wall = at; },
  };
}

test('opt-in replay is one witnessed emote, personalized through compact and ordinary sockets', () => {
  const f = fixture();
  f.emote();
  assert.equal(f.draws, 0, 'initial quiet period');
  f.tick(mimicDelayMs);
  f.emote('unknown-clip');
  assert.equal(f.draws, 0, 'only catalog emotes survive authority');
  f.emote();
  const payload = f.witness.snapshot.game.mimic;
  assert.ok(payload);
  assert.deepEqual(Object.keys(payload).sort(), ['appearance', 'emote', 'pose', 'until']);
  assert.deepEqual(payload.pose, [4, 0, 4, 0]);
  assert.equal(payload.emote, 'wave');
  assert.ok(Number.isInteger(payload.appearance) && payload.appearance >= 0 && payload.appearance < 12);
  assert.doesNotMatch(JSON.stringify(payload), /PrivateName|nickname|chat|mic|never/);
  assert.equal(f.source.snapshot.game.mimic, undefined);
  assert.equal(f.other.snapshot.game.mimic, undefined);
  assert.equal(f.witness.snapshot.players.length, 3, 'not a roster entry');
  f.tick(mimicDurationMs);
  assert.equal(f.witness.snapshot.game.mimic, undefined);
  f.emote();
  assert.equal(f.draws, 1);
});

test('an unobserved player in cover cannot change where another client sees a mimic', () => {
  const options = {extraCovers:[
    {id:'locker.anchor',entry:[4,1.62,4],threshold:[4,1.62,3.75]}]};
  // Place the bystander on an authored fixture node, independent of the default lobby spawn.
  const stage = f => { f.room.players.get(f.other.welcome.id).pose = [4,0,4,0]; };
  const visible = fixture(options);
  stage(visible);
  visible.tick(mimicDelayMs);
  visible.emote();
  assert.equal(visible.witness.snapshot.game.mimic,undefined,'avoid a visible player at the anchor');

  const hidden = fixture(options);
  stage(hidden);
  hidden.other.send('cover-enter',{round:0,key:'locker.anchor'});
  hidden.tick(mimicDelayMs);
  assert.equal(hidden.other.snapshot.game.myCover,'locker.anchor');
  assert.equal(hidden.witness.snapshot.players.find(p=>p.id===hidden.other.welcome.id).pose,null);
  hidden.emote();
  assert.deepEqual(hidden.witness.snapshot.game.mimic?.pose,[4,0,4,0],
    'hidden occupancy must not veto the fictional anchor');
  assert.equal(hidden.other.snapshot.game.mimic,undefined);
});

test('unflagged rooms, every incompatible mode and unseen sources never roll', () => {
  for (const options of [{enabled: false}, {mode: 'hunt'}, {mode: 'seek'}]) {
    const f = fixture(options);
    f.tick(mimicDelayMs);
    f.emote();
    assert.equal(f.draws, 0);
    assert.equal(f.witness.snapshot.game.mimic, undefined);
  }
  const behind = fixture();
  behind.tick();
  behind.witness.send('pose', {pose: [0, 0, 0, 0]});
  behind.tick(mimicDelayMs);
  behind.emote();
  assert.equal(behind.draws, 0);
  const airborne = fixture();
  airborne.tick();
  airborne.source.send('pose', {pose: [0, 0, 3, 0], body: poseAirborne});
  airborne.tick(mimicDelayMs);
  airborne.emote();
  assert.equal(airborne.draws, 0);
  const hidden = fixture();
  hidden.source.send('cover-enter', {round: 0, key: 'locker.demo'});
  hidden.tick(mimicDelayMs);
  assert.equal(hidden.witness.snapshot.players.find(p => p.id === hidden.source.welcome.id).pose, null);
  hidden.emote();
  assert.equal(hidden.draws, 0);
});

test('unsafe map, missed roll or an obstruction cannot yield retries or linger', () => {
  const failed = fixture({roll: .99});
  failed.tick(mimicDelayMs);
  failed.emote();
  failed.emote();
  assert.equal(failed.draws, 1);
  assert.equal(failed.witness.snapshot.game.mimic, undefined);

  const obstructedPlacement = fixture();
  obstructedPlacement.obstruction(2);
  obstructedPlacement.tick(mimicDelayMs);
  obstructedPlacement.emote();
  assert.equal(obstructedPlacement.draws, 1);
  assert.equal(obstructedPlacement.witness.snapshot.game.mimic, undefined);

  for (const interrupted of [f => f.obstruction(2), f => f.source.leave(),
    f => f.source.send('fall', {round: 0}),
    f => f.source.send('cover-enter', {round: 0, key: 'locker.demo'}), f => f.witness.send('start')]) {
    const f = fixture();
    f.tick(mimicDelayMs);
    f.emote();
    assert.ok(f.witness.snapshot.game.mimic);
    interrupted(f);
    f.tick();
    assert.equal(f.witness.snapshot.game.mimic, undefined);
  }
});

test('the witness can approach the fictional anchor without touching a fake player or rerolling', () => {
  const f = fixture();
  f.tick(mimicDelayMs);
  f.emote();
  const cue = f.witness.snapshot.game.mimic;
  assert.ok(cue);
  const [x, y, z] = cue.pose;
  for (let step = 1; step <= 15; step++) {
    f.tick(110);
    f.witness.send('pose', {pose: [x * step / 17, y, z * step / 17, -3 * Math.PI / 4]});
    f.tick(10);
  }
  const accepted = f.room.players.get(f.witness.welcome.id).pose;
  assert.ok(Math.hypot(accepted[0] - x, accepted[2] - z) < 1.2);
  assert.ok(f.time < cue.until, 'approach, not natural expiry');
  assert.equal(f.witness.snapshot.game.mimic, undefined);
  assert.equal(f.source.snapshot.game.mimic, undefined);
  assert.equal(f.other.snapshot.game.mimic, undefined);
  f.emote();
  assert.equal(f.draws, 1);
});

test('the replay reader and rendering lifecycle discard excess data, stale frames and invalid clips', () => {
  const scene = new Scene(), calls = [];
  const replay = createMimicActor(scene, {}, (_model, appearance) => ({
    root: new Group(),
    update(_dt, {emote}) { calls.push({appearance, emote}); },
    dispose() { calls.push('disposed'); },
  }));
  const cue = {pose: [4, 0, 5, .1], appearance: 5, emote: 'clap', until: 3040, chat: 'never'};
  assert.deepEqual(readMimicCue(cue, 1000), {pose: cue.pose, appearance: 5, emote: 'clap', until: 3040});
  assert.equal(readMimicCue({...cue, emote: 'injected'}, 1000), null);
  assert.equal(readMimicCue({...cue, pose: [4, 0, 5, Infinity]}, 1000), null);
  assert.equal(replay.sync(cue, 1000, 120), true);
  assert.deepEqual(scene.children[0].position.toArray(), [4, 0, 5]);
  assert.deepEqual(calls[0], {appearance: {seed: 5}, emote: 'clap'});
  assert.equal(replay.sync(null, 999, 125), false);
  assert.equal(replay.update(160, .04), true);
  assert.equal(replay.update(2161, .04), true);
  assert.equal(replay.sync(cue, 3100, 2200), false);
  assert.equal(scene.children.length, 0);
  assert.equal(calls.at(-1), 'disposed');
});

function hopSample(f, y, air, ms=120) {
  f.tick(ms);
  f.source.send('pose', {pose: [0, y, 3, 0], body: air ? poseAirborne : 0});
  f.tick(0);
}

test('a delayed witnessed physical hop receives a fictional replay without a new room roll', () => {
  const f = fixture();
  f.tick(mimicDelayMs);
  hopSample(f, 0, false);
  hopSample(f, .23, true);
  hopSample(f, .38, true);
  assert.equal(f.draws, 0, 'not before landing');
  hopSample(f, 0, false);
  assert.equal(f.draws, 1);
  const {mimic} = f.witness.snapshot.game;
  assert.ok(mimic);
  assert.deepEqual(Object.keys(mimic).sort(), ['action', 'appearance', 'pose', 'until']);
  assert.deepEqual(mimic.pose, [4, 0, 4, 0]);
  assert.equal(mimic.action, 'hop');
  assert.equal(f.source.snapshot.game.mimic, undefined);
  assert.equal(f.other.snapshot.game.mimic, undefined);
  f.tick(mimicDurationMs);
  f.emote();
  assert.equal(f.draws, 1, 'one shared roll for emotes and hops');
});

test('airborne bits alone, stale samples, hidden hops and unflagged modes cannot trigger a replay', () => {
  for (const [options, invalid] of [[{}, 'no-rise'], [{}, 'stale'], [{}, 'unseen'],
      [{enabled:false}, 'disabled'], [{mode:'seek'}, 'wrong-mode']]) {
    const f = fixture(options);
    f.tick(mimicDelayMs);
    hopSample(f, 0, false);
    hopSample(f, invalid === 'no-rise' ? 0 : .23, true);
    if (invalid === 'unseen') {
      f.witness.send('pose', {pose: [0, 0, 0, 0]});
    }
    hopSample(f, invalid === 'no-rise' ? 0 : .38, true, invalid === 'stale' ? 450 : 120);
    if (invalid === 'unseen') {
      f.witness.send('pose', {pose: [0, 0, 0, Math.PI]});
    }
    hopSample(f, 0, false);
    assert.equal(f.draws, 0, invalid);
  }
});

test('hop replay is a canned vertical motion and never consumes source path or audio', () => {
  const scene = new Scene(), motions = [];
  const replay = createMimicActor(scene, {}, () => ({
    root: new Group(), update(_dt, motion) { motions.push(motion); }, dispose() {},
  }));
  const cue = {action: 'hop', pose: [4, 0, 4, 0], appearance: 5, until: 3400, audio: 'ignored', sourcePath: [1, 4, 5]};
  assert.deepEqual(readMimicCue(cue, 1000), {action:'hop', pose: cue.pose, appearance: 5, until: 3400});
  assert.equal(readMimicCue({...cue, action:'forged'}, 1000), null);
  assert.equal(readMimicCue({...cue, emote:'wave'}, 1000), null);
  assert.equal(replay.sync(cue, 1000, 20), true);
  assert.deepEqual(scene.children[0].position.toArray(), [4,0,4]);
  replay.update(540, .04);
  assert.deepEqual(scene.children[0].position.toArray(), [4,.36,4]);
  assert.deepEqual(motions.at(-1), {air:true});
  replay.update(910, .04);
  assert.deepEqual(scene.children[0].position.toArray(), [4,0,4]);
  assert.deepEqual(motions.at(-1), {air:false});
  assert.equal(replay.update(2420, .04), true);
  assert.equal(scene.children.length, 0);
});

function groundSample(f, {x = 0, z = 3, yaw = 0, body = 0, ms = 120} = {}) {
  f.tick(ms);
  f.source.send('pose', {pose: [x, 0, z, yaw], body, track: [69, 62, 77]});
  f.tick(0);
}

test('continuous witnessed ground locomotion, crouch and turns produce only catalog actions', () => {
  for (const action of ['walk', 'crouch', 'turn-left', 'turn-right']) {
    const f = fixture();
    f.tick(mimicDelayMs);
    groundSample(f);
    for (let n = 1; n <= 3; n++) {
      const signs = {'turn-left':1, 'turn-right':-1};
      groundSample(f, {
        z: action === 'walk' ? 3 + n * .24 : 3,
        yaw: (signs[action] ?? 0) * n * .35,
        body: action === 'crouch' ? poseCrouched : 0,
      });
      if (n < 3) assert.equal(f.draws, 0);
    }
    const cue = f.witness.snapshot.game.mimic;
    assert.equal(cue?.action, action);
    assert.deepEqual(Object.keys(cue).sort(), ['action', 'appearance', 'pose', 'until']);
    assert.deepEqual(cue.pose, [4, 0, 4, Math.PI / 4]);
    assert.equal(f.source.snapshot.game.mimic, undefined);
    assert.equal(f.other.snapshot.game.mimic, undefined);
    assert.equal(f.draws, 1);
  }
});

test('stale, alternate turn directions and viewing gaps do not create gesture evidence', () => {
  for (const reason of ['gap', 'alternating', 'invisible', 'stationary']) {
    const f = fixture();
    f.tick(mimicDelayMs);
    groundSample(f);
    for (let n = 1; n <= 4; n++) {
      if (n === 2 && reason === 'invisible') f.witness.send('pose', {pose:[0,0,0,0]});
      if (n === 3 && reason === 'invisible') f.witness.send('pose', {pose:[0,0,0,Math.PI]});
      groundSample(f, {
        yaw: reason === 'alternating' ? (n % 2 ? .5 : 0) : reason === 'stationary' ? 0 : n * .33,
        ms: reason === 'gap' && n === 2 ? 450 : 120,
      });
    }
    assert.equal(f.draws, 0, reason);
    assert.equal(f.witness.snapshot.game.mimic, undefined);
  }
});

test('walk, crouch and turn playback uses bounded canned motion, then disposes', () => {
  const cue = {pose: [4, 0, 4, 0], appearance: 5, until: 3400, sourcePose: [69, 62, 77]};
  for (const action of ['walk', 'crouch', 'turn-left', 'turn-right']) {
    const scene = new Scene(), motions = [];
    const actor = createMimicActor(scene, {}, () => ({
      root: new Group(), update(_dt, evidence) { motions.push(evidence); }, dispose() {},
    }));
    const parsed = readMimicCue({...cue, action}, 1000);
    assert.deepEqual(Object.keys(parsed).sort(), ['action', 'appearance', 'pose', 'until']);
    assert.equal(actor.sync({...cue, action}, 1000, 0), true);
    actor.update(510, .04);
    if (action === 'walk') {
      assert.ok(motions.at(-1).speed > 0);
      actor.update(1000,.04);
      assert.ok(Math.abs(scene.children[0].position.distanceTo(new Vector3(...cue.pose)) - mimicWalkMeters) < 1e-6);
      assert.equal(motions.at(-1).speed, 0);
    }
    if (action === 'crouch') assert.equal(motions.at(-1).crouched, true);
    if (action.includes('turn')) assert.equal(Math.sign(scene.children[0].rotation.y), action === 'turn-left' ? 1 : -1);
    actor.update(2400, .04);
    assert.equal(scene.children.length, 0);
  }
});
