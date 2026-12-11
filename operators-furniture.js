import {Vector3} from 'three';
import {createRoomItems} from './room-items.js';
import {poseAirborne} from './room-snapshots.js';

// Narrow Operators adapter: only existing authored whole heavy pieces solved
// by the existing shared ownership/pose rules. No new solver or client home.
export function createOperatorsFurniture({authored, hit, school, grounded}) {
  const catalogue = new Map();
  for (const entry of authored) {
    if (entry.family !== 'sofa' || entry.mass <= 20 || catalogue.has(entry.id)) continue;
    catalogue.set(entry.id, {home:entry.home.toArray(), base:entry.box.min.y});
  }
  if (!catalogue.size) return null;
  const physics = createRoomItems(hit,school.propMotionClear,school.ownCover,undefined,{gripPhase:phase=>phase==='filming'});
  const down = new Vector3(0,-1,0), probe = new Vector3();
  const from = new Vector3(), to = new Vector3();
  const readers = new WeakMap();
  const admitted = (player,at) => player.grip2 && player.pose && at-player.poseAt<=350 &&
    !(player.body & poseAirborne) && grounded(player.pose);
  function command(room,player,message,at) {
    if (room.game.phase !== 'filming' || message.round !== room.game.round) return false;
    const home = catalogue.get(message.id);
    if (!home || !['grab','hold','drop'].includes(message.action)) return false;
    const item = room.game.items?.get(message.id);
    if (message.action === 'drop') {
      if (!item || item.owner !== player.id) return false;
      readers.delete(player);
      // Leave at the last accepted live transform, without a speculative coast.
      return physics.command(room,player,{...message,pose:[...item.p,...item.q],coast:false},at,true);
    }
    if (!admitted(player,at)) return false;
    if (message.action === 'grab') {
      if (item?.owner || (!item && (room.game.items?.size ?? 0) >= 2)) return false;
      const position = item?.p ?? home.home, rotation = item?.q ?? [0,0,0,1];
      // Never admit an arbitrary initial client point or a spoofed lighter item.
      const accepted = physics.command(room,player,{...message,heavy:true,pose:[...position,...rotation]},at,
        Array.isArray(message.contact));
      if (accepted) readers.set(player,{feet:player.pose.slice()});
      return accepted;
    }
    if (!item || item.owner !== player.id || !Array.isArray(message.pose) || message.pose.length !== 7 ||
        !message.pose.every(Number.isFinite)) return false;
    const driven = readers.get(player);
    if (!driven) return false;
    const candidate = message.pose;
    const [dx,dz] = [candidate[0]-item.p[0],candidate[2]-item.p[2]];
    const [fx,fz] = [player.pose[0]-driven.feet[0],player.pose[2]-driven.feet[2]];
    const travel = Math.hypot(dx,dz), step = Math.hypot(fx,fz);
    const length = Math.hypot(...candidate.slice(3));
    const dot = candidate.slice(3).reduce((sum,value,index)=>sum+value*item.q[index],0)/Math.max(1e-6,length);
    const turn = 2*Math.acos(Math.min(1,Math.abs(dot)));
    // Stationary Rapier clients may send rest poses; never integrate fractional
    // changes on an unchanged body step, or let repeated packets build drift.
    if (step < .008) return true;
    if (Math.abs(candidate[1]-home.home[1]) > .085 || length < .8 || length > 1.2 ||
        Math.hypot(candidate[3],candidate[5])/length > .09 || travel > step*1.45+.003 ||
        (travel > .015 && fx*dx+fz*dz < 0) || turn > .10 + step*3.4) return false;
    // The real school floor must support the piece at its home floor band.
    // Ignore only this authored prop's own baked triangles, not nearby furniture.
    const contact=hit(probe.set(candidate[0],home.base+.20,candidate[2]),down,.45,message.id);
    if (!contact || Math.abs(contact.point.y-home.base)>.14) return false;
    if (!physics.command(room,player,message,at,true)) return false;
    readers.set(player,{feet:player.pose.slice()});
    return true;
  }

  return {
    checkpoint(game) {
      if (!game.items?.size) return undefined;
      // Keep only accepted transforms. Driver leases, wake state and coast
      // are runtime-only and must never cross an authority restart.
      return physics.snapshot(game).items.map(({id,p,q})=>[id,[...p],[...q]]);
    },
    restore(game,records,at) {
      if (records === undefined) return true;
      const vector=(value,length)=>Array.isArray(value) && value.length===length &&
        value.every(n=>Number.isFinite(n) && Math.abs(n)<=1000);
      if (!Array.isArray(records) || records.length>2) return false;
      const items=new Map();
      for (const record of records) {
        if (!Array.isArray(record) || record.length!==3) return false;
        const [id,p,q]=record, home=catalogue.get(id);
        if (!home || items.has(id) || !vector(p,3) || !vector(q,4) ||
          Math.abs(p[1]-home.home[1])>.085 || Math.abs(Math.hypot(...q)-1)>.01 ||
          Math.hypot(q[0],q[2])>.09) return false;
        const contact=hit(probe.set(p[0],home.base+.20,p[2]),down,.45,id);
        if (!contact || Math.abs(contact.point.y-home.base)>.14) return false;
        items.set(id,{id,p:[...p],q:[...q],heavy:true,owner:null,state:'idle',since:at,v:null});
      }
      game.items=items;
      return true;
    },
    command,
    tick(room,at) { physics.tick(room,at); },
    reset(room) { physics.reset(room.game); },
    finish(room,at) {
      for (const player of room.players.values()) {
        readers.delete(player);
        physics.release(room.game,player.id,at,room);
      }
    },
    release(room,player,at) { readers.delete(player); physics.release(room.game,player.id,at,room); },
    motion(room,player,pose,at) { physics.motion(room,player,pose,at); },
    state(room,player,at) {
      const state = physics.snapshot(room.game);
      return {...state,...(player.grip2 && {grip2:true}), ...(state.items && {items:physics.withGrips(room.game,player,
        [...room.players.values()],state.items,at)})};
    },
    props(room) {
      return physics.snapshot(room.game).items ?? [];
    },
    visible(room,camera,item) {
      return school.propMotionClear(room.game,from.fromArray(camera),to.fromArray(item.p),item.id);
    },
  };
}
