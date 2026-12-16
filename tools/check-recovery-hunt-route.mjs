// Regression receipt on the checked-in RC07 geometry (run npm run build first).
// These are simulated peers with a controlled clock, not a browser or human match.
import {Vector3} from 'three';
import {buildZoneArena} from './arena-zones.js';
import {readArenaMap,buildAuthorityNavigation,describeSchool} from './export_arena_collision.js';
import {loadMapCollision} from './check_map_geometry.js';
import {createRoomHub} from '../room-hub.js';
import {createArenaRoomRules} from '../room-arena.js';
import {createSchoolInteractions} from '../room-school.js';
import {stationTask,stationPulse} from '../hunt-station.js';
import {solvesHuntObjective} from '../hunt-objectives.js';
import assert from 'node:assert/strict';
const {map,bytes}=await readArenaMap(true);
const collision=await loadMapCollision(bytes,{extended:true,room305:true,rc07:true});
const layout=describeSchool(collision);
const school=createSchoolInteractions(layout,collision.hit);
const classic=buildAuthorityNavigation(map,collision,true).arena;
const zones=buildZoneArena(map,classic,collision.meshes,collision.doors);
const probes=[];
for(const [profile,arena] of Object.entries({classic,zones})){
  let ms=30_000, code, room;
  const q={profile,method:'scripted-authority-only',version:map.version,geometry:map.geometry.sha256,vertices:arena.nodes.length,players:[],stages:[]};
  probes.push(q);
  const rules=createArenaRoomRules('hunt',arena,collision.hit,layout,{playtestStations:true});
  const hub=createRoomHub({mapVersion:map.version,modes:{hunt:rules},now:()=>ms});
  function newPeer(index) {
    const frames=[];
    const ws={readyState:1,bufferedAmount:0,send(text){frames.push(JSON.parse(text));},close(){this.readyState=3;}};
    const recv=(message)=>hub.receive(ws,message);
    recv({type:'enter',mode:'hunt',version:map.version,code,commandAcks:true,ownerEpoch:true,huntSteps:true,huntSync:true,huntLid:true,panelRepair:true,huntTasks:true});
    const w=frames[0];assert.equal(w.type,'welcome');
    code=w.code;let seq=0;
    return {index,id:w.id,
      send(type,opts={}){recv({type,seq:++seq,ownerEpoch:room.ownerEpoch,round:room.game.round,...opts});return frames.at(-1)?.accepted===true;},
      move(pose){recv({type:'pose',pose});},
      get pose(){return room.players.get(w.id).pose;}};
  }
  const host=newPeer(0), a=newPeer(1), b=newPeer(2);
  room=hub.rooms.get(code);
  const tick=(delay=50)=>{ms+=delay;hub.tick();};
  assert.equal(host.send('start'),true);
  tick();
  for(const side of [host,a,b])assert.equal(side.send('ready'),true);
  tick();tick(10000);
  assert.equal(room.game.phase,'round');
  const seek=(origin,goal)=>{
    const first=arena.nearestNode(new Vector3().fromArray(origin));
    const queue=[first],back=new Map([[first,null]]);
    for(const cur of queue){
      if(cur.position.distanceTo(goal.position)<.8){
        const path=[]; for(let x=cur;x;x=back.get(x))path.unshift(x.position.clone());return path;
      }
      for(const near of cur.links)if(!back.has(near)){back.set(near,cur);queue.push(near);}
    }
    return [];
  };
  function walk(peer,index) {
    const path=seek(peer.pose,arena.taskNodes[index]);
    const receipt={peer:peer.index,panel:index,path:path.length,accepted:0,meters:0};
    q.players.push(receipt);
    if(!path.length){receipt.reason='no-nav-path';return false;}
    for(const k of path){
      const origin=new Vector3().fromArray(peer.pose);
      const length=origin.distanceTo(k);
      if(length<.006)continue;
      const count=Math.ceil(length/.095);
      for(let i=1;i<=count;i++){
        const old=new Vector3().fromArray(peer.pose), goal=origin.clone().lerp(k,i/count);
        const yaw=peer.pose[3];
        // Advance ordinary server time and submit the next feet sample through
        // room-hub, including its real motion/range/phase/collision guards.
        tick(50);
        peer.move([...goal.toArray(),yaw]);
        const accepted=new Vector3().fromArray(peer.pose);
        if(accepted.distanceTo(goal)>.003){
          const h=collision.hit(goal.clone().add(new Vector3(0,.3,0)),new Vector3(0,-1,0),1.3)?.point.y;
          const hasFloor=Number.isFinite(h), inside=hasFloor&&arena.contains(goal.x,goal.z,h);
          const zone=!!arena.zoneStep&&(!hasFloor||!arena.zoneStep([...old.toArray(),yaw],[...goal.toArray(),yaw],h));
          old.y+=.7; goal.y+=.7;
          receipt.rejection={hasFloor,inside,crossesZone:zone,clear:school.bodyMotionClear(room.game,old,goal),delta:goal.distanceTo(old)};
          return false;
        }
        receipt.accepted++;receipt.meters+=old.distanceTo(accepted);
      }
    }
    receipt.remaining=new Vector3().fromArray(peer.pose).distanceTo(arena.taskNodes[index].position);
    return true;
  }
  for(let index=0;index<room.game.panels;index++){
    if(!walk(a,index)||!walk(b,index))break;
    const s={index};
    q.stages.push(s);
    s.firstLid=a.send('lid',{index});
    s.hold=room.players.get(a.id).lid?.duration??null;
    if(!s.firstLid||s.hold!==1)break;
    tick(1025);
    s.lidReady=a.send('lid-ready',{index});
    if(!s.lidReady)break;
    const steps=room.game.huntSteps;
    let i=0;
    s.pairs=0; s.kinds=[];
    while(!room.game.done.has(index)&&i++<16){
      const state=steps.states[index], card=stationTask(steps.seed,index,state.stage,null,steps.sync);
      if(!s.kinds.includes(card.kind))s.kinds.push(card.kind);
      let input;
      if(card.kind==='sync'){
        tick(Math.max(1,state.readyAt+820-ms));
        const sign=stationPulse(card,state,ms).left;
        const first=a.send('panel',{index,input:sign,revision:state.revision});
        // Different peer and the same local authority clock/pulse; test the
        // permitted concurrent revision without treating it as a render test.
        const second=b.send('panel',{index,input:sign,revision:state.revision});
        s.pairs+=Number(first&&second);if(!first||!second)break;
      }else{
        tick(Math.max(1,state.readyAt-ms));
        if(card.kind==='sequence')input=card.sequence[state.inputs.length];
        else if(card.kind==='diagnose')input=card.choices.findIndex(row=>row.join()===card.sample.slice().reverse().join())+1;
        else input=[[1],[2],[3],[1,2],[1,3],[2,3],[1,2,3]].find(bits=>solvesHuntObjective(card,[...state.inputs,...bits]))[0];
        if(!(i%2===0?a:b).send('panel',{index,input,revision:state.revision}))break;
      }
    }
    s.finished=room.game.done.has(index);
    if(!s.finished)break;
  }
  tick();
  q.result={winner:room.game.winner,reason:room.game.resultReason,done:room.game.done.size,quota:room.game.quota};
  q.ok=q.result.winner==='students'&&q.result.reason==='quota'&&q.result.done===4&&q.result.quota===4&&
    q.stages.length===4&&q.stages.every(s=>s.firstLid&&s.hold===1&&s.lidReady&&s.finished)&&
    q.stages.some(s=>s.pairs===1)&&new Set(q.stages.flatMap(s=>s.kinds)).size===4;
}
console.log(JSON.stringify(probes,null,2));
if (!probes.every(p=>p.ok)) process.exitCode=1;

