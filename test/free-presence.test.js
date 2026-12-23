import test from 'node:test';
import assert from 'node:assert/strict';
import {Group, Mesh, PerspectiveCamera, Scene, Vector3} from 'three';
import {jamb} from './helpers/presence-jamb.js';
import {createHorrorDirector} from '../horror-director.js';
import {createUnknownStudent} from '../unknown-student.js';
import {createSoloSession, directorMode} from '../solo.js';

const eye = 1.62;
function view() {
  const camera = new PerspectiveCamera(72, 16 / 9, .1, 120);
  camera.position.y = eye;
  camera.updateMatrixWorld();
  return camera;
}
function hall(p, d, length) {
  if (d.y === -1) return {point: new Vector3(p.x, 0, p.z)};
  if (d.y === 1 && length > 2.5) return {point: new Vector3(p.x, 4, p.z)};
  return null;
}
function setup(options = {}) {
  const camera = view(), scene = new Scene(), calls = [];
  let ends = 0;
  const roomTone = {
    start(kind, source, level) {
      calls.push({kind, point:source.point.clone(), level});
      return true;
    },
    update() {return true;},
    cancel() {ends++;},
  };
  const play = createSoloSession({scene, roomTone, hit:hall, opening:120, directorRandom:() => .15, ...options});
  const tick = (steps = 1, {walking = false, eligible = true, locker = false, foreground = true} = {}) => {
    camera.updateMatrixWorld();
    for (let i = 0; i < steps; i++) play.update(.02, camera, eye, .25, eligible, walking, locker, foreground);
  };
  return {play, scene, camera, tick, calls, ends: () => ends};
}

test('Free is not a room, a lobby, or a different mode', () => {
  assert.equal(directorMode({mode:'solo'}), true);
  for (const settings of [{mode:'hunt'}, {lan:true}, {networkMode:'free'}, {schoolLobby:true}]) {
    assert.equal(directorMode({mode:'solo',...settings}), false);
    const {play,tick,calls} = setup({observer:false,directed:false});
    tick(3600);
    assert.equal(play.observer, undefined);
    assert.equal(play.reviewCue('E'), false);
    assert.deepEqual(calls, []);
    play.dispose();
  }
});

test('a seeded 15-minute route can stay normal; even all-zero rolls respect opening, cooldown and rolling cap', () => {
  function run(roll, seconds) {
    const events = [];
    let t;
    const director = createHorrorDirector({
      opening:112, random:() => roll,
      tryCue() {events.push(t); return true;},
      trySound() {throw Error('two outcomes from one opportunity');},
    });
    for (t = 0; t < seconds; t++) director.update(1, true);
    return events;
  }
  assert.deepEqual(run(.82, 900), []);
  const events = run(0, 2000);
  assert.equal(events[0] + 1, 112);
  assert.ok(events.length >= 3);
  events.forEach((t, i) => {
    if (i) assert.ok(t - events[i - 1] >= 120);
    if (i > 1) assert.ok(t - events[i - 2] >= 900);
  });
});

test('normal walking permits C after the quiet opening; sprint, an active task and reduced/off do not', () => {
  let hit;
  const {play,camera,tick} = setup({directorRandom:()=>0, hit:(...args)=>hit(...args)});
  hit = jamb(camera);
  tick(479, {walking:true});
  assert.equal(play.observer.visible, false);
  camera.position.x = 1;
  tick(1, {walking:true});
  assert.equal(play.observer.visible, true);
  play.dispose();
  for (const [level, eligible, available] of [[1,false,true],[1,true,false],[.42,true,true],[0,true,true]]) {
    const run = setup({directorRandom:()=>0, intensity:()=>level, available:()=>available});
    run.tick(500,{eligible});
    assert.equal(run.play.reviewCue('C'), false);
    assert.equal(run.play.observer.visible, false);
    if (level === .42) assert.equal(run.calls[0].level, .42);
    else assert.deepEqual(run.calls, []);
    run.play.dispose();
  }
});

test('A: hear, leave, return to the same unobstructed place once; mute and partitions do not count', () => {
  let audible = false, wall = false;
  const {play,camera,tick,calls} = setup({
    hearBuilding:()=>audible,
    hit:(p,d,n) => wall && d.x ? {point:new Vector3()} : hall(p,d,n),
  });
  const returnVisit = () => {camera.position.x = 7; tick(4); camera.position.x = 0; tick(4);};
  tick(20);
  audible = true;
  returnVisit();
  assert.equal(play.reviewCue('A'), false);
  tick(18);
  assert.equal(play.reviewCue('A'), false);
  camera.position.x = 7;
  tick(4);
  camera.position.x = .7;
  tick(4);
  wall = true;
  assert.equal(play.reviewCue('A'), false);
  wall = false;
  assert.equal(play.reviewCue('A'), true);
  assert.equal(play.reviewCue('C'), false);
  assert.equal(calls[0].kind, 'hush');
  play.resetCorridor();
  returnVisit();
  assert.equal(play.reviewCue('A'), false);
  play.dispose();
});

test('B: a stationary listener can turn away from a fixed rear trace; E: a real ceiling and no forced figure', () => {
  let ceiling = false;
  const {camera,play,tick,calls,ends} = setup({hit:(p,d,n) => d.y === 1 && !ceiling ? null : hall(p,d,n)});
  tick(10,{walking:true});
  assert.equal(play.reviewCue('B'), false);
  tick(5);
  assert.equal(play.reviewCue('B'), true);
  const {point,kind} = calls[0];
  assert.equal(kind, 'step');
  assert.ok(point.z > 3 && Math.abs(point.x) > 1 && point.y < .4);
  const snapshot = point.clone();
  camera.rotation.y = Math.PI;
  tick();
  assert.deepEqual(point, snapshot);
  assert.equal(play.observer.visible, false);
  tick(1,{locker:true});
  assert.equal(ends(), 1);
  tick();
  assert.equal(play.reviewCue('E'), false);
  ceiling = true;
  assert.equal(play.reviewCue('E'), true);
  assert.equal(calls[1].kind, 'after');
  assert.ok(calls[1].point.y > camera.position.y);
  camera.position.x = 5.2;
  tick();
  assert.equal(ends(), 2);
  assert.equal(play.observer.visible, false);
  play.dispose();
});

test('active beats and figures cancel on a hidden frame, blocked input, reduced settings, context loss or exit', () => {
  for (const cue of ['C','E']) for (const reason of ['hidden','locker','setting','lost','exit']) {
    let level = 1, available = true;
    let hit;
    const {play,scene,camera,tick,ends} = setup({intensity:()=>level, available:()=>available, hit:(...args)=>hit(...args)});
    hit = cue === 'C' ? jamb(camera) : hall;
    tick();
    assert.equal(play.reviewCue(cue), true);
    if (reason === 'setting') level = 0;
    if (reason === 'lost') available = false;
    if (reason === 'exit') play.dispose();
    tick(1,{foreground:reason !== 'hidden', locker:reason === 'locker'});
    assert.equal(play.observer.visible, false, reason);
    if (cue === 'E') assert.equal(ends(), 1, reason);
    play.dispose();
    tick(20);
    assert.equal(play.reviewCue('C'), false);
    assert.equal(scene.children.length, 0);
  }
});

test('C: a cold 464 ms frame must not eat the rendered interval; depth passes are insufficient (simulated draw)', () => {
  for (const hz of [15,30,60]) {
    const camera = view(), part = new Mesh(), root = new Group();
    root.add(part);
    let milliseconds = 0;
    const actor = createUnknownStudent(new Scene(),{root,update(){}},jamb(camera),{
      directed:true,confirmDraw:true,now:()=>milliseconds,random:()=>.15,
    });
    assert.equal(actor.requestAppearance(camera,eye), true);
    const p = root.position.clone().add(new Vector3(0,1.28,0)).project(camera);
    assert.ok(Math.abs(p.x) >= .7 && Math.abs(p.x) <= .93 && Math.abs(p.y) < .83);
    part.onAfterRender(null,null,camera,part.geometry,{});
    assert.equal(actor.submitted,false);
    milliseconds = 464;
    part.onAfterRender(null,null,camera,part.geometry,part.material);
    assert.equal(actor.submitted,true);
    const start = root.position.clone();
    let frames = 0;
    while (root.visible && root.position.equals(start) && frames < hz) {
      frames++;
      milliseconds += 1000 / hz;
      actor.update(frames === 1 ? .25 : 1 / hz, camera, eye);
    }
    assert.ok(frames / hz >= .36 && frames / hz <= .44, frames / hz);
    assert.equal(root.visible, true);
    for (let frame = 0; frame < hz && root.visible; frame++) actor.update(1 / hz, camera, eye);
    assert.equal(root.visible, false);
    assert.ok(root.position.distanceTo(start) > 1.2);
    actor.dispose();
    part.geometry.dispose();
  }
});

test('C rejects absent floors, no exit, blocked rays, unsubmitted reservations and lost supports', () => {
  const camera = view();
  for (const hit of [hall,()=>null,(p,d,n)=>d.y ? hall(p,d,n) : {point:p.clone()}]) {
    const actor = createUnknownStudent(new Scene(),{root:new Group(),update(){}},hit,{directed:true});
    assert.equal(actor.requestAppearance(camera,eye),false);
    actor.dispose();
  }
  for (const issue of ['missing draw','removed floor','turn away','door']) {
    const floor = new Group();
    new Group().add(floor);
    let door = false;
    const hit = jamb(camera, floor, () => door ? 'all' : 'normal');
    const actor = createUnknownStudent(new Scene(),{root:new Group(),update(){}},hit,{directed:true,confirmDraw:issue==='missing draw'});
    camera.rotation.set(0,0,0);
    camera.updateMatrixWorld();
    assert.equal(actor.requestAppearance(camera, eye), true);
    if (issue === 'removed floor') floor.removeFromParent();
    if (issue === 'turn away') {camera.rotation.y = Math.PI; camera.updateMatrixWorld();}
    if (issue === 'door') door = true;
    actor.update(.01,camera,eye);
    if (issue === 'missing draw') actor.update(.25,camera,eye);
    assert.equal(actor.root.visible,false,issue);
    actor.dispose();
  }
});

test('a longer C requires one opaque full-height mask, then walks the sleeve and trailing foot out too', () => {
  const up = new Vector3(0,1,0);
  for (const mode of ['glass', 'chest only', 'opaque']) for (const hz of [15,30,60]) {
    const camera = view();
    const side = new Vector3(.79 * Math.tan(Math.PI / 5) * camera.aspect, 0, -1)
      .normalize().applyAxisAngle(up, Math.PI / 2);
    const mask = {material:{transparent:mode === 'glass'}};
    const hit = (p,d,len) => {
      if (p === camera.position && len > 5 && d.dot(side) * len > .58 &&
          (mode !== 'chest only' || p.y + d.y * len > .7)) {
        return {point:p.clone().addScaledVector(d,4),object:mask};
      }
      return hall(p,d,len);
    };
    const root = new Group();
    const actor = createUnknownStudent(new Scene(),{root,update(){}},hit,{directed:true,random:()=>.15});
    const accepted = actor.requestAppearance(camera,eye,true,true);
    assert.equal(accepted,mode === 'opaque',mode);
    if (accepted) {
      const start = root.position.clone();
      for (let frame = 0; frame < 2 * hz && root.visible; frame++) actor.update(1/hz,camera,eye);
      assert.equal(root.visible,false);
      assert.ok(root.position.distanceTo(start) > 1.2);
    }
    actor.dispose();
  }
});

test('a brief glimpse does not pop when the viewer moves or only the chest is masked', () => {
  for (const changed of ['open', 'chest']) {
    let mode = 'normal';
    const camera = view(), root = new Group();
    const actor = createUnknownStudent(new Scene(), {root,update(){}}, jamb(camera, null, () => mode),
      {directed:true,random:()=>.15});
    assert.equal(actor.requestAppearance(camera, eye, false), true);
    const start = root.position.clone();
    mode = changed;
    for (let frame = 0; frame < 96; frame++) actor.update(1/60, camera, eye);
    assert.equal(root.visible, true);
    assert.ok(root.position.distanceTo(start) > 1.2);
    mode = 'all';
    actor.update(.15, camera, eye);
    assert.equal(root.visible, false);
    actor.dispose();
  }
});

test('a closing door can interrupt and release a stride without clipping or deleting the figure', () => {
  let blocked = false;
  const camera = view(), root = new Group(), landing = jamb(camera);
  const hit = (p,d,l) => blocked && p.y === .18 && d.y === 0 ? {point:p.clone()} : landing(p,d,l);
  const actor = createUnknownStudent(new Scene(), {root,update(){}}, hit, {directed:true,random:()=>.15});
  assert.equal(actor.requestAppearance(camera,eye,false), true);
  const start = root.position.clone();
  blocked = true;
  for (let i = 0; i < 48; i++) actor.update(1/60, camera, eye);
  assert.ok(root.position.equals(start));
  assert.equal(root.visible, true);
  blocked = false;
  for (let i = 0; i < 90 && root.visible; i++) actor.update(1/60, camera, eye);
  assert.ok(root.position.distanceTo(start) > 1.2);
  assert.equal(root.visible, false);
  actor.dispose();
});

test('a fast start plays without the watcher, who joins once his model has arrived', () => {
  const scene = new Scene();
  const play = createSoloSession({scene, hit:hall, opening:120, awaitWitness:true, directorRandom:() => .15});
  const camera = new PerspectiveCamera();
  assert.equal(play.observer, undefined);
  assert.equal(play.ambientBusy, false);
  assert.doesNotThrow(() => { play.update(1/60, camera, 1.62); play.noteActivity(); play.resetCorridor(); });
  play.meetWitness(null, 30);
  const watcher = play.observer;
  assert.ok(watcher);
  play.meetWitness(null, 30);
  assert.equal(play.observer, watcher, 'only one watcher');
  play.dispose();
});
