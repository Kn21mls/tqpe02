import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOperatorsRound} from '../operators-round.js';

test('an accepted in-frame handoff preserves the original sealed take, is credited once per same location and survives restore',()=>{
  const setup={visible:()=>true,editorial:true};
  const teams=['host','guest'];
  let round=createOperatorsRound(teams,0,setup);
  const record=(editorialRound,t)=>{
    editorialRound.pose('host',[0,1,0,0],t);
    editorialRound.pose('guest',[0,1,-2,Math.PI],t);
    assert.equal(editorialRound.command('host','record',t),true);
    editorialRound.pose('host',[0,1,0,0],t+160);
    editorialRound.pose('guest',[0,1,-2,Math.PI],t+160);
    editorialRound.tick(t+170);
    editorialRound.pose('host',[0,1,0,0],t+540);
    editorialRound.pose('guest',[0,1,-2,Math.PI],t+540);
    assert.equal(editorialRound.command('host','offer',t+540,'guest'),true);
    assert.equal(editorialRound.command('guest','accept',t+541),true);
  };
  record(round,0);
  assert.deepEqual(round.snapshot('guest').clips,[]);
  const archive=round.checkpoint();
  round=createOperatorsRound(teams,0,{...setup,archive});
  round.pose('host',[0,1,0,0],700);
  assert.equal(round.command('host','claim',700),true);
  record(round,700);
  round.finish(1500);
  const a=round.snapshot('host'), b=round.snapshot('guest');
  assert.deepEqual(a.result,b.result);
  assert.deepEqual(a.result.editing,{counts:{team:1},bonus:0});
  assert.deepEqual([a.clips[0].score,a.clips[1].score],[6,0]);
  assert.equal(round.clip('guest',1).events[0].kind,'camera-handoff');
  assert.equal(round.clip('guest',2).events[0].original,false);
  const sealed=round.checkpoint(), inconsistent=structuredClone(sealed);
  inconsistent.clips[1].events[0].original=true;
  inconsistent.clips[1].score=6;
  inconsistent.clips[1].views=inconsistent.clips[0].views;
  inconsistent.clips[1].edit=structuredClone(inconsistent.clips[0].edit);
  assert.throws(()=>createOperatorsRound(teams,0,{...setup,archive:inconsistent}),/Invalid Operators archive/);
  assert.deepEqual(createOperatorsRound(teams,0,{...setup,archive:sealed}).snapshot('host').result,a.result);
  assert.throws(()=>createOperatorsRound(teams,0,{visible:()=>true,archive}),/opt-in/);
  const legacy=createOperatorsRound(teams,0,{visible:()=>true});
  record(legacy,0);
  legacy.finish(700);
  assert.equal(legacy.snapshot('host').result.editing,undefined);
  assert.equal(legacy.clip('guest',1).score,0);
});

test('higher editorial target is immutable through restore and an empty miss never advances it',()=>{
  const team=['host','guest'];
  const opts={visible:()=>true,editorial:true,edition:2};
  const highest=createOperatorsRound(team,0,opts);
  const expected={kind:'simulatedViews',amount:160,categories:3,combinations:1};
  assert.deepEqual(highest.snapshot('host').target,expected);
  highest.finish(1000);
  assert.equal(highest.snapshot('host').result.targetReached,false);
  assert.equal(highest.nextEdition(),2);
  assert.deepEqual(createOperatorsRound(team,0,{...opts,edition:0,archive:highest.checkpoint()})
    .snapshot('guest').target,expected);
});
