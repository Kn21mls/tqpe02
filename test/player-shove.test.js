import test from 'node:test';
import assert from 'node:assert/strict';
import {aimedShoveTarget, carryChoice, createSelfFallRecovery, createShoveRecovery, parseShoveFall} from '../player-shove.js';
import {poseDown} from '../room-snapshots.js';

const game = {phase: 'round', shoveAvailable: true, shoveTargets: ['a','b','enemy', 'legacy', 'hidden','upstairs','down']};
const players = [
  {id:'self',team:'red',pose:[0,0,0,0]},
  {id:'a',team:'red',pose:[0,0,-.5,0]},
  {id:'b',team:'blue',pose:[1.34,0,-.1,0]},
  {id:'enemy',team:'blue',pose:[0,0,-1.2,0]},
  {id:'private',team:'blue',pose:[0,0,-.5,0]},
  {id:'hidden',team:'blue',pose:null},
  {id:'upstairs',team:'blue',pose:[0,1,-.5,0]},
  {id:'down',team:'blue',pose:[0,0,-.5,0],body:poseDown},
];
const hint = {mode:'chaos',game,players,self:'self',feet:[0,0,0],yaw:0,clear:()=>true};
const fall = {at:2453,feet:[1,0,5],yaw:.45,impulse:[1.4,.52,0]};

test('shove hint derives from the server private allowlist and accepted visible poses', () => {
  assert.equal(aimedShoveTarget(hint),'enemy');
  assert.equal(aimedShoveTarget({...hint,clear:()=>false}),null,'a physical wall masks the hint');
  assert.equal(aimedShoveTarget({...hint,feet:[0,0,2]}),null,'out of reach');
  assert.equal(aimedShoveTarget({...hint,yaw:Math.PI}),null,'outside front cone');
  assert.equal(aimedShoveTarget({...hint,mode:'seek'}),null);
  assert.equal(aimedShoveTarget({...hint,game:{...game,phase:'prep'}}),null);
  assert.equal(aimedShoveTarget({...hint,game:{phase:'round'}}),null,'old servers advertise no shove');
  assert.equal(aimedShoveTarget({...hint,game:{...game,shoveTargets:[]}}),null);
  assert.equal(aimedShoveTarget({...hint,players:[{...players[0],body:poseDown},...players.slice(1)]}),null);
});

test('shove parses only finite server pose and bounded impulse', () => {
  assert.deepEqual(parseShoveFall(fall),fall);
  assert.notEqual(parseShoveFall(fall).feet,fall.feet);
  assert.equal(parseShoveFall({...fall,at:-1}),null);
  assert.equal(parseShoveFall({...fall,feet:[Infinity,0,5]}),null);
  assert.equal(parseShoveFall({...fall,impulse:[30,.52,0]}),null);
});

test('authoritative shove snapshot and event only start one physical fall, even after stand', () => {
  const state=createShoveRecovery();
  let starts=0;
  const tumble=()=>{starts++;return true;};
  state.reset(3);
  assert.equal(state.start(fall,2,tumble),false);
  assert.equal(state.start(fall,3,tumble),true);
  assert.equal(state.start(fall,3,tumble),false);
  assert.equal(state.down,true);
  const pose=[2,0,5,.45];
  assert.equal(state.accept(3,pose,spot=>assert.deepEqual(spot,{x:2,y:0,z:5,yaw:.45})),true);
  assert.equal(state.start(fall,3,tumble),false);
  assert.equal(state.down,false);
  assert.equal(starts,1);
  state.reset(4);
  assert.equal(state.start(fall,4,tumble),true,'new round accepts a new fall identity');
});

test('shove recovery waits for authoritative stand; retries use the original safe area', () => {
  const state=createShoveRecovery();
  const calls=[];
  const rises=[];
  state.reset(3);
  state.start(fall,3,()=>true);
  const spot={x:2,y:0,z:5,yaw:.45};
  const send=(...args)=>{calls.push(args);return true;};
  const rise=pose=>rises.push(pose);
  assert.equal(state.request(1000,spot,send),true);
  assert.equal(state.request(1300,spot,send),false);
  assert.equal(state.down,true);
  assert.equal(state.request(1700,spot,send),true);
  assert.deepEqual(calls,[['stand',{round:3,pose:[2,0,5,.45]}],['stand',{round:3,pose:[1,0,5,.45]}]]);
  assert.equal(state.reconcile(3,2453,null,{pose:[2,0,5,.45],body:0},rise),false,'old snapshot cannot end fall');
  assert.equal(state.reconcile(3,2550,fall,{pose:[1,0,5,.45],body:0},rise),false,'private fall still active');
  assert.equal(state.reconcile(3,2550,null,{pose:[1,0,5,.45],body:poseDown},rise),false);
  assert.equal(state.reconcile(3,2550,null,{pose:[2,0,5,.45],body:0},rise),true);
  assert.deepEqual(rises,[spot]);
  assert.equal(state.down,false);
});

test('carry consent controls are private, explicit, and require current authority state', () => {
  const game = {round:12, phase:'round', carryTargets:['downAlly']};
  assert.deepEqual(carryChoice(game,'offer','downAlly'), {round:12, action:'offer', target:'downAlly'});
  assert.equal(carryChoice(game,'offer','other'),null);
  assert.equal(carryChoice(game,'accept'),null,'a near ally cannot manufacture consent');
  assert.equal(carryChoice(game,'cancel'),null);
  const offered={...game, carryOffers:[{id:'invalid',from:'enemy'},{id:28,from:'carrier',until:1250}]};
  assert.deepEqual(carryChoice(offered,'accept'), {round:12, action:'accept',offerId:28});
  assert.deepEqual(carryChoice(offered,'decline'), {round:12, action:'decline',offerId:28});
  assert.equal(carryChoice({...offered,phase:'end'},'accept'),null);
  assert.deepEqual(carryChoice({...game,carryPartner:'carrier'},'cancel'), {round:12,action:'cancel'});
});

test('active carry locks get-up and follows only accepted anchors, including the final drop location', () => {
  const state=createShoveRecovery(), steps=[], requests=[];
  state.reset(3);
  state.start(fall,3,()=>true);
  const receive=(feet,carried,at=fall.at,round=3)=>state.followCarry({...fall,feet,at},round,carried,(...step)=>{steps.push(step);return true;});
  assert.equal(receive([2,0,5],false),false,'an offer alone never moves the body');
  assert.equal(receive([2,0,5],true,1),false,'ignore a different fall');
  assert.equal(receive([2,0,5],true,fall.at,2),false,'ignore a different round');
  assert.equal(receive([2,0,5],true),true);
  assert.equal(receive([2,0,5],true),true);
  assert.equal(receive([2,0,5.5],true),true);
  const stand={x:3,y:0,z:6,yaw:.45};
  const send=(...args)=>{requests.push(args);return true;};
  assert.equal(state.request(1000,stand,send),false);
  assert.equal(receive([2,0,6],false),true);
  assert.deepEqual(steps,[[[2,0,5],true],[[2,0,5.5],true],[[2,0,6],false]]);
  assert.equal(state.request(1100,stand,send),true);
  assert.equal(state.request(1800,stand,send),true);
  assert.deepEqual(requests[1],['stand',{round:3,pose:[2,0,6,.45]}],'retry uses the last accepted drop, not the initial fall');
});

test('self-triggered fall waits for acknowledgement and retries a refused stand from the original feet', () => {
  const recovery = createSelfFallRecovery();
  recovery.reset(7);
  recovery.sent(100);
  const sends = [], rises = [];
  const send = (type, payload) => (sends.push({type, ...payload}), true);
  const rise = pose => rises.push(pose);
  const spot = {x: 2, y: 0, z: 5, yaw: 0.4};
  assert.equal(recovery.request(110, spot, send), true);
  assert.deepEqual(sends, [], 'no stand goes out before the fall is acknowledged');
  let adopts = 0;
  const game = {round: 7, myFall: {at: 1000, feet: [1, 0, 5], yaw: 0}};
  const down = {body: poseDown, pose: [1, 0, 5, 0]};
  assert.equal(recovery.observe(game, 1020, down, () => ++adopts, rise), true);
  assert.equal(recovery.observe(game, 1100, down, () => ++adopts, rise), false);
  assert.equal(adopts, 1);
  assert.equal(recovery.request(800, spot, send), true);
  assert.deepEqual(sends[0], {type: 'stand', round: 7, pose: [2, 0, 5, 0.4]});
  assert.equal(recovery.request(1000, spot, send), true);
  assert.equal(sends.length, 1, 'room round trip cannot be spammed');
  assert.equal(recovery.request(1450, spot, send), true);
  assert.deepEqual(sends[1]?.pose, [1, 0, 5, 0.4]);
  assert.deepEqual(rises, [], 'client never predicts accepted stand');
  assert.equal(recovery.observe({...game, myFall: null}, 2850, {body: 0, pose: [1, 0.05, 5, 0.4]}, () => ++adopts, rise), true);
  assert.deepEqual(rises, [{x: 1, y: 0.05, z: 5, yaw: 0.4}]);
  assert.equal(recovery.accept([1, 0.05, 5, 0.4], rise), false, 'late stand event cannot replay rise');
});

test('unaccepted self fall allows local recovery and pending state resets on a new round', () => {
  const recovery = createSelfFallRecovery();
  recovery.reset(1);
  recovery.sent(10);
  assert.equal(recovery.request(1509, null, assert.fail), true);
  assert.equal(recovery.request(1510, null, assert.fail), false);
  recovery.sent(2000);
  recovery.reset(2);
  assert.equal(recovery.request(2010, null, assert.fail), false);
});
