import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOperatorsRound} from '../operators-round.js';
import {createSchoolOperatorsRoomRules} from '../room-operators-school.js';
import {prepareSourceArena} from '../tools/export_arena_collision.js';

test('RC07: a single gesture and an idle camera at the real spawn cannot win or reveal a witness', async()=>{
  const source = await prepareSourceArena(true);
  for (const at of [1000,1001]) {
    const rules = createSchoolOperatorsRoomRules({...source,operatorsAssignment:true});
    const members = ['a','b'].map(id=>({id,socket:true,operatorsAssignment:true}));
    const room={game:rules.create(),owner:'a',players:new Map(members.map(p=>[p.id,p])),broadcast(){}};
    const command=(p,type,t,options={})=>rules.command(room,p,{type,round:room.game.round,...options},at+t);
    const snapshot=(p,t)=>rules.snapshotFor(room,p,{players:members,game:{}},at+t).game;
    const [a,b]=members;
    for(const p of members) {
      const pose=snapshot(p,0).lobbySpawn;
      assert.ok(rules.acceptPose(room,p,pose,at,{pitch:0}));
      Object.assign(p,{pose,poseAt:at,cameraPitch:0,body:0});
    }
    assert.ok(command(a,'start',0));
    assert.ok(command(a,'operators-record',0));
    for(let t=125;t<=5600;t+=125) {
      for(const p of members) p.poseAt=at+t;
      rules.tick(room,at+t);
      if(t===500) assert.ok(command(b,'emote',t,{emote:'wave'}));
    }
    assert.ok(command(a,'operators-stop',5600));
    assert.ok(command(a,'operators-review',5650));
    const {assignment,result,clips}=snapshot(a,5700).operators;
    assert.deepEqual(clips[0].kinds,['comedy']);
    assert.equal(result.targetReached,false);
    assert.equal(assignment.angles,1);
    assert.ok(assignment.views<400);
  }
});

test('a second shot needs a 3 m change of position or a genuine role swap, not idle trade',()=>{
  const a=[0,1.62,0,0,-.15], b=[0,1.62,-2,Math.PI,-.15];
  for (const shift of [0,2.9,3,'swap']) {
    const r=createOperatorsRound(['a','b'],0,{assignment:{v:1,seed:0,round:1,manifest:'0'.repeat(64)},visible:()=>true});
    function tick(t,second=false,up=0) {
      const swap=second&&shift==='swap', x=second&&!swap ? shift : 0;
      r.pose('a',[x,a[1]+(swap?up:0),...a.slice(2)],t,t,[swap?up:0,swap&&up?2:0]);
      r.pose('b',[x,b[1]+(!swap?up:0),...b.slice(2)],t,t,[swap?0:up,!swap&&up?2:0]);
      r.tick(t);
    }
    tick(0); r.command('a','record',0);
    for(let t=125;t<=1250;t+=125) {
      tick(t);
      if(t===500) assert.ok(r.signal('comedy',[0,1.2,-2],t,{id:'b',emote:'clap'}));
    }
    r.command('a','stop',1250);
    const swapped=shift==='swap';
    if(swapped) {
      assert.ok(r.command('a','offer',1280,'b'));
      assert.ok(r.command('b','accept',1300));
      assert.equal(r.snapshot('b').assignment.angleCue,'reverse');
    }
    tick(4000,true);
    assert.ok(r.command(swapped?'b':'a','record',4000));
    for(let t=4125;t<=5500;t+=125) {
      tick(t,true,t>=4375&&t<4750?.38:0);
      if(t===4750) assert.ok(r.signal('stunt',swapped?[0,1.2,0]:[shift,1.2,-2],t,undefined,swapped?'a':'b'));
    }
    r.finish(5600);
    const snap=r.snapshot('a');
    assert.equal(snap.result.targetReached,swapped||shift>=3);
    assert.equal(snap.assignment.angles,swapped||shift>=3?2:1);
    const restored=createOperatorsRound(['a','b'],0,{archive:r.checkpoint(),assignment:{v:1,seed:0,round:1,manifest:'0'.repeat(64)}});
    assert.deepEqual(restored.snapshot('b').result,snap.result);
    assert.deepEqual(restored.snapshot('b').assignment,snap.assignment);
  }
});
