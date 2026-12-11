import test from 'node:test';
import assert from 'node:assert/strict';
import {aimedShoveTarget, createShoveRecovery, parseShoveFall} from '../player-shove.js';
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
