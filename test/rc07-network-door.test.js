import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSchoolInteractions} from '../room-school.js';

const matrix = (x,z) => [1,0,0,0, 0,1,0,0, 0,0,1,0, x,0,z,1];
const door = (key,pair,x) => ({key,pair,center:[x+.5,1,0],matrix:matrix(x,0),min:[0,0,-.04],max:[1,2,.04]});
const oldDoor = door('old',undefined,3);
const create = () => createSchoolInteractions({covers:[],doors:[door('left','right',0),door('right','left',1),oldDoor]},()=>false);

test('RC07 authority opens and closes a reciprocal pair atomically, keyed by either leaf',()=>{
  const school=create(), game={}, a={pose:[.45,0,1,0]}, b={pose:[1.55,0,1,0]};
  assert.equal(school.command(game,a,{type:'door',key:'left',side:1},1000,true),true);
  assert.deepEqual(school.snapshot(game),{schoolRevision:1,doorsOpen:[['left',1],['right',-1]]});
  assert.equal(school.command(game,b,{type:'door',key:'right',side:1},1000,true),true);
  assert.deepEqual(school.snapshot(game),{schoolRevision:2,doorsOpen:[]});
  assert.equal(school.command(game,b,{type:'door',key:'right',side:1},1300,true),true);
  assert.deepEqual(school.snapshot(game).doorsOpen,[['right',1],['left',-1]]);
});
test('paired door blocks both leaves if a prop blocks the sister swing and legacy doors remain independent',()=>{
  const school=create(), game={items:new Map([['chair_test',{id:'chair_beech#fake', state:'idle',p:[1.55,0,.35]}]])};
  const actor={pose:[.45,0,1,0]};
  assert.equal(school.command(game,actor,{type:'door',key:'left',side:1},1000,true),false);
  assert.deepEqual(school.snapshot(game).doorsOpen,[]);
  assert.equal(school.command(game,{pose:[3.35,0,1,0]},{type:'door',key:'old',side:-1},1100,true),true);
  assert.deepEqual(school.snapshot(game).doorsOpen,[['old',-1]]);
});
