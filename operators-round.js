import {mimicDurationMs, mimicEmote, readMimicCue} from './mimic-cue.js';

// Map- and renderer-independent VHS round. Callers provide accepted world poses
// and gameplay signals; this module never reads a screen, microphone or device.
export const operatorsRules = Object.freeze({
  version: 1, minPlayers: 2, maxPlayers: 4, roundMs: 180_000, clipMs: 24_000,
  sampleMs: 125, maxClips: 6, maxEvents:16, maxRecordedProps:2, handoffMetres: 2.5, signalRange: 18,
});
// Fixed at admission; reconnects do not make a sealed target easier or harder.
const viewTargets = Object.freeze({2:160, 3:320, 4:500});
// Do not turn housekeeping (a lens transfer or opening a door) or a
// not-yet-wired stunt signal into a personal progression contribution.
const contributionKinds = new Set(['anomaly','creature','comedy','prop-motion']);
const isContribution = clip => clip.events.some(event=>event.original===true && contributionKinds.has(event.kind));
const outranks = (clip, best) => !best || clip.score>best.score || (clip.score===best.score && clip.views>best.views);
const maxDoors = 96, maxDoorChanges = 32;
const weights = Object.freeze({anomaly: 50, creature: 35, stunt: 20, comedy: 12, door: 4, 'prop-motion':10, 'camera-handoff':6});
const categories=Object.freeze({comedy:'funny',anomaly:'scary',creature:'scary',door:'unusual',
  stunt:'spectacle','prop-motion':'spectacle','camera-handoff':'team'});
const combos=Object.freeze([
  ['stunt-reaction','stunt','comedy',8],
  ['crew-beat','comedy','camera-handoff',6],
  ['door-reaction','door','comedy',5],
]);
export const operatorsClipScoreLimit = operatorsRules.maxEvents*Math.max(...Object.values(weights)) +
  Math.max(...combos.map(combo=>combo[3]));
export const operatorsSimulatedViews = score => Math.min(100_000,score * 12 + Math.floor(score ** 1.35));

function editingSummary(events,previous) {
  const counts={};
  for (const event of events) if (event.original && Object.hasOwn(categories,event.kind)) {
    const category=categories[event.kind];
    counts[category]=(counts[category] ?? 0)+1;
  }
  // Only one bonus per take, and each combo only once per round.
  const combo=combos.find(([id,first,second])=>!previous.some(clip=>clip.edit?.combo===id) &&
    events.some(a=>a.original && a.kind===first && events.some(b=>b.original && b.kind===second &&
      Math.abs(a.at-b.at)<=3000)));
  return {counts,bonus:combo?.[3] ?? 0,...(combo && {combo:combo[0]})};
}
const round3 = n => Math.round(n * 1000) / 1000;
const validVector = (p, lengths) => Array.isArray(p) && lengths.includes(p.length) &&
  p.every(n => Number.isFinite(n) && Math.abs(n) <= 1000);
const validApparition = value => Array.isArray(value) && value.length===7 &&
  validVector(value.slice(0,4),[4]) && Math.abs(value[3])<=Math.PI+.001 &&
  Number.isInteger(value[4]) && value[4]>=0 && value[4]<12 && mimicEmote(value[5]) &&
  Number.isInteger(value[6]) && value[6]>=0 && value[6]<mimicDurationMs;
const validPose = p => validVector(p, [4, 5]);
const angle = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(id);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const copyPose = p => [round3(p[0]), round3(p[1]), round3(p[2]),
  round3(angle(0, p[3])), round3(Math.max(-Math.PI / 2, Math.min(Math.PI / 2, p[4] ?? 0)))];

const originalityKey = event => [event.kind, ...event.position.map(value=>Math.floor(value / .75)),
  event.animation?.emote ?? ''].join(':');

function sealEvents(events, covered, previous, editorial) {
  let score=0;
  const sealed=events.map(event=>{
    const key=originalityKey(event);
    const original=!covered.has(key);
    if (original) { covered.add(key); score+=weights[event.kind]; }
    return {...event,original};
  });
  const edit=editorial ? editingSummary(sealed,previous) : undefined;
  score+=edit?.bonus ?? 0;
  return {sealed,edit,score,views:operatorsSimulatedViews(score)};
}

// Checkpoint metadata is not an independent source of event originality,
// contribution, or audience. Re-derive the same bounded seal in clip order.
function validSealedEvents(clip, covered, previous, editorial, team) {
  let last=-1;
  for (const event of clip.events) {
    if (!event || typeof event.kind!=='string' || !Object.hasOwn(weights,event.kind) || !Number.isInteger(event.at) ||
        event.at<last || event.at<0 || event.at>clip.duration || !validVector(event.position,[3]) ||
        ![0,1,2].every(index=>Object.hasOwn(event.position,index)) ||
        typeof event.original!=='boolean' ||
        Object.keys(event).some(key=>!['at','kind','position','original','animation'].includes(key))) return false;
    if (Object.hasOwn(event,'animation')) {
      const animation=event.animation;
      if (event.kind!=='comedy' || !animation || !team.includes(animation.id) ||
          animation.id===clip.owner || !validId(animation.emote) ||
          Object.keys(animation).some(key=>key!=='id' && key!=='emote')) return false;
    }
    last=event.at;
  }
  const {sealed,edit,score,views}=sealEvents(clip.events,covered,previous,editorial);
  return clip.score===score && clip.views===views &&
    sealed.every((event,index)=>event.original===clip.events[index].original) &&
    JSON.stringify(clip.edit)===JSON.stringify(edit);
}

function validRecordedWorldFrames(clip) {
  const ids = clip.objectIds;
  if (ids !== undefined && (!Array.isArray(ids) || ids.length > operatorsRules.maxRecordedProps ||
      ids.some(id=>typeof id!=='string' || !id.length || id.length>120) || new Set(ids).size!==ids.length)) return false;
  return clip.frames.every(frame=>(frame.apparition===undefined || validApparition(frame.apparition)) &&
    (frame.objects === undefined || (Array.isArray(frame.objects) &&
    frame.objects.length<=operatorsRules.maxRecordedProps && frame.objects.every(record=>
      Array.isArray(record) && record.length===3 && ids?.includes(record[0]) &&
      validVector(record[1],[3]) && validVector(record[2],[4]) &&
      Math.abs(Math.hypot(...record[2])-1) <= .01))));
}

export function createOperatorsRound(ids, now, {visible = () => false, doors, archive, props, propVisible, apparition, editorial = false, edition = 0} = {}) {
  if (!Array.isArray(ids) || ids.length < 2 || ids.length > 4 || new Set(ids).size !== ids.length ||
      !ids.every(validId) || !Number.isFinite(now)) throw new TypeError('Invalid Operators team or clock');
  const team = [...ids];
  // Old archives keep their original rule set even if the host now opts in.
  if (archive?.editorial === true && !editorial) throw new TypeError('Operators editorial opt-in is required for this archive');
  editorial = archive ? archive.editorial === true : editorial;
  edition=editorial ? (archive ? archive.edition ?? 0 : edition) : 0;
  if (!Number.isInteger(edition) || edition<0 || edition>2) throw new TypeError('Invalid Operators target edition');
  const target = {kind:'simulatedViews', amount:viewTargets[team.length],
    ...(edition===1 && {categories:2}), ...(edition===2 && {categories:3,combinations:1})};
  const poses = new Map();
  const clips = [];
  const lastSignal = new Map();
  const covered = new Set();
  const opened = new Map();
  let holder = ids[0], phase = 'filming', active = null, time = now, view = null;
  let handoff = null;
  const deadline = now + operatorsRules.roundMs;
  const relative = stamp => Math.round(stamp - now);
  if (archive) {
    if (archive.version !== operatorsRules.version || !['filming','review'].includes(archive.phase) ||
        !Number.isFinite(archive.time) || archive.time < now || !Array.isArray(archive.clips) ||
        archive.clips.length > operatorsRules.maxClips ||
        archive.clips.some((clip,index,all) => clip?.id !== index + 1 || clip.version !== operatorsRules.version ||
          !team.includes(clip.owner) || !Number.isFinite(clip.duration) || clip.duration < 500 || clip.duration > operatorsRules.clipMs ||
          !Array.isArray(clip.frames) || clip.frames.length < 2 || clip.frames.length > operatorsRules.clipMs / operatorsRules.sampleMs + 1 ||
          !Array.isArray(clip.events) || clip.events.length > operatorsRules.maxEvents || !validRecordedWorldFrames(clip) || (clip.doorTrack?.length ?? 0) > maxDoorChanges + 1 ||
          !validSealedEvents(clip,covered,all.slice(0,index),editorial,team)) ||
        (archive.view && (archive.phase !== 'review' || !archive.clips.some(clip => clip.id === archive.view.clip) ||
          !Number.isFinite(archive.view.at) || archive.view.at < 0 || archive.view.at > relative(archive.time) ||
          !team.includes(archive.view.by)))) throw new TypeError('Invalid Operators archive');
    time = archive.time;
    phase = archive.phase;
    clips.push(...structuredClone(archive.clips));
    for (const pair of Array.isArray(archive.opened) ? archive.opened.slice(0,operatorsRules.maxClips) : []) {
      if (!Array.isArray(pair) || pair.length !== 2) continue;
      const [id, members] = pair;
      if (clips.some(clip=>clip.id===id) && Array.isArray(members)) opened.set(id,new Set(members.slice(0,team.length).filter(id=>team.includes(id))));
    }
    view = archive.view ? {...archive.view} : null;
    // No archived peer had a live socket. Resume filming with explicit
    // fresh claim; a pending transfer and unfinished take are not restored.
    holder = null;
  }
  const livePose = id => {
    const item = poses.get(id);
    return item && (time - item.at) <= 500 ? item.pose : null;
  };
  const stop = stamp => {
    if (!active) return;
    const {frames, events, doorTrack} = active;
    const duration = Math.round(stamp - active.start);
    if (frames.length >= 2 && duration >= 500) {
      const {sealed,edit,score,views}=sealEvents(events,covered,clips,editorial);
      const objectIds = [...new Set(frames.flatMap(frame=>(frame.objects ?? []).map(([id])=>id)))];
      clips.push({id: clips.length + 1, version: operatorsRules.version, owner: active.owner, duration, frames, events:sealed, score, views,
        ...(doorTrack.length && {doorTrack}), ...(objectIds.length && {objectIds}), ...(edit && {edit})});
    }
    active = null;
  };
  const finish = () => {
    phase = 'review';
    handoff = null;
    holder = null;
  };
  const advance = stamp => {
    if (!Number.isFinite(stamp) || stamp < time) return false;
    time = stamp;
    if (handoff && time > handoff.expires) handoff = null;
    if (active && time >= Math.min(active.start + operatorsRules.clipMs, deadline)) {
      stop(Math.min(active.start + operatorsRules.clipMs, deadline));
    }
    if (phase === 'filming' && time >= deadline) {
      finish();
    }
    return true;
  };
  const inFrame = (camera, position, clear = visible) => {
    const dist = distance(camera, position);
    if (dist < .2 || dist > operatorsRules.signalRange) return false;
    const pitch = camera[4];
    const dot = (-Math.sin(camera[3]) * Math.cos(pitch) * (position[0] - camera[0]) +
      Math.sin(pitch) * (position[1] - camera[1]) -
      Math.cos(camera[3]) * Math.cos(pitch) * (position[2] - camera[2])) / dist;
    return dot >= Math.cos(Math.PI / 5) && clear(camera, position);
  };
  const recordDoors = () => {
    if (!active || typeof doors !== 'function' || active.doorsOverflow) return;
    const state = doors();
    if (!Array.isArray(state) || state.length > maxDoors ||
        !state.every(pair => Array.isArray(pair) && pair.length === 2 &&
          typeof pair[0] === 'string' && pair[0].length > 0 && pair[0].length <= 100 &&
          (pair[1] === -1 || pair[1] === 1))) return;
    // A bounded baseline plus one-entry deltas for normal door commands. A
    // large or over-budget transition explicitly ends historical coverage.
    const open = new Map(state);
    if (open.size !== state.length) return;
    const before = active.doorState;
    const changes = [...new Set([...before.keys(), ...open.keys()])].flatMap(id => {
      const side = open.get(id) ?? 0;
      return (before.get(id) ?? 0) === side ? [] : [[id, side]];
    });
    if (before.size === 0 && active.doorTrack.length === 0 || changes.length) {
      const delta = active.doorTrack.length === 0 || (active.doorTrack.length < maxDoorChanges && changes.length <= 4)
        ? changes : null;
      active.doorTrack.push({at:Math.round(time - active.start), delta});
      active.doorState = open;
      if (!delta) active.doorsOverflow = true;
    }

  };
  const sample = () => {
    if (!active) return;
    const camera = livePose(holder);
    const elapsed = Math.round(time - active.start);
    if (!camera || (active.frames.length && elapsed - active.frames.at(-1).at < operatorsRules.sampleMs)) return;
    const actors = team.filter(id => id !== holder).flatMap(id => {
      const pose = livePose(id);
      if (!pose || !inFrame(camera, pose)) return [];
      const motion = poses.get(id)?.motion;
      return [motion ? [id, pose, motion] : [id, pose]];

    });
    const objects = typeof props === 'function' && typeof propVisible === 'function' ? props().slice(0,operatorsRules.maxRecordedProps)
      .flatMap(item => typeof item.id === 'string' && item.id.length <= 120 &&
        validVector(item.p,[3]) && validVector(item.q,[4]) &&
        inFrame(camera,item.p,look => propVisible(look,item))
        ? [[item.id,item.p.map(round3),item.q.map(round3)]] : []) : null;
    if (objects && active.objectMotion) {
      const visible = new Set();
      for (const [id,position] of objects) {
        visible.add(id);
        const trace = active.objectMotion.get(id);
        if (!trace || elapsed-trace.at>500) active.objectMotion.set(id,{at:elapsed,position});
        else {
          trace.at=elapsed;
          const travelled = Math.hypot(position[0]-trace.position[0],position[2]-trace.position[2]);
          if (travelled >= .18 && active.events.length < operatorsRules.maxEvents && !active.creditedProps.has(id)) {
            active.events.push({at:elapsed,kind:'prop-motion',position:[...position]});
            active.creditedProps.add(id);
          }
        }
      }
      for (const id of active.objectMotion.keys()) if (!visible.has(id)) active.objectMotion.delete(id);
    }
    let captured;
    if (editorial && typeof apparition === 'function') {
      // The room adapter returns only a live fictional cue visible to this
      // holder, not player identity/positions. The camera is a second LOS gate.
      const cue=readMimicCue(apparition(holder,time),time);
      if (cue?.emote && inFrame(camera,[cue.pose[0],cue.pose[1]+1.26,cue.pose[2]])) {
        captured=[...cue.pose.map(round3),cue.appearance,cue.emote,Math.floor(mimicDurationMs-(cue.until-time))];
        const previous=active.frames.at(-1);
        if (!active.capturedCreature && active.events.length<operatorsRules.maxEvents && previous?.apparition &&
            elapsed-previous.at<=350) {
          active.capturedCreature=true;
          active.events.push({at:elapsed,kind:'creature',position:[captured[0],round3(captured[1]+1.26),captured[2]]});
        }
      }
    }
    active.frames.push({at: elapsed, camera, actors, ...(objects && {objects}), ...(captured && {apparition:captured})});
  };

  function teamResult() {
    const result = {clips:clips.length, score:0, simulatedViews:0, originalEvents:0,
      repeatedEvents:0, teamRequesters:0, bestClip:null};
    const requesters = new Set();
    const editing={counts:{},bonus:0};
    let best;
    for (const clip of clips) {
      result.score += clip.score;
      if (editorial && clip.edit) {
        editing.bonus += clip.edit.bonus;
        for (const key of new Set(Object.values(categories))) {
          const count=clip.edit.counts[key];
          if (count) editing.counts[key]=(editing.counts[key] ?? 0)+count;
        }
      }
      result.simulatedViews += clip.views;
      for (const event of clip.events) {
        if (event.original === false) result.repeatedEvents++;
        else result.originalEvents++;
      }
      for (const member of opened.get(clip.id) ?? []) requesters.add(member);
      if (outranks(clip,best)) best = clip;
    }
    result.teamRequesters = requesters.size;
    result.bestClip = best?.id ?? null;
    result.targetReached = result.simulatedViews >= target.amount &&
      Object.keys(editing.counts).length >= (target.categories ?? 0) &&
      (!target.combinations || editing.bonus>0);
    return editorial ? {...result,editing} : result;
  }

  return {
    get phase() { return phase; },
    nextEdition() {
      return editorial && phase==='review' && teamResult().targetReached ? Math.min(2,edition+1) : edition;
    },
    // Server-only projection from sealed footage. Playback and simulated
    // views never change it; nothing identifying the event leaves this API.
    qualifiedClips(id) {
      if (phase !== 'review' || !team.includes(id)) return 0;
      return clips.filter(clip=>clip.owner===id &&
        isContribution(clip)).length;
    },
    // Read only sealed, meaningful takes. An exact tie keeps the first take.
    highlight(id) {
      if (phase!=='review' || !team.includes(id)) return null;
      const best=clips.reduce((best,clip)=>isContribution(clip) && outranks(clip,best) ? clip : best,null);
      return best ? {clip:best.id,score:best.score,simulatedViews:best.views} : null;
    },
    checkpoint() {
      return structuredClone({version:operatorsRules.version, phase, time, clips, view, ...(editorial && {editorial:true,edition}),
        opened:[...opened].map(([id,members])=>[id,[...members]])});
    },
    finish(stamp) {
      if (!advance(stamp) || phase !== 'filming') return false;
      stop(time);
      finish();
      return true;
    },
    tick(stamp) { if (advance(stamp)) sample(); },
    pose(id, pose, stamp, observedAt = stamp, motion) {
      if (!team.includes(id) || !validPose(pose) || !Number.isFinite(observedAt) || observedAt > stamp ||
          stamp - observedAt > 500 || !advance(stamp) || phase !== 'filming') return false;
      // Optional accepted body feet and coarse animation bits; never a rig track.
      const safeMotion = Array.isArray(motion) && motion.length === 2 && Number.isFinite(motion[0]) &&
        Math.abs(motion[0]) <= 1000 && Number.isInteger(motion[1]) && motion[1] >= 0 && motion[1] <= 3
        ? [round3(motion[0]), motion[1]] : undefined;
      poses.set(id, {pose: copyPose(pose), at: observedAt, motion:safeMotion});
      return true;
    },
    disconnect(id, stamp) {
      if (!team.includes(id) || !advance(stamp)) return;
      poses.delete(id);
      if (handoff && [handoff.from, handoff.to].includes(id)) handoff = null;
      if (holder === id) {
        stop(time);
        holder = team.find(other => other !== id && livePose(other)) ?? null;
      }
    },
    command(id, type, stamp, argument) {
      if (!team.includes(id) || !advance(stamp)) return false;
      if (phase === 'review') {
        if (type === 'play' && clips.some(clip => clip.id === argument)) {
          view = {clip: argument, at: relative(time), by: id};
          return true;
        }
        return false;
      }
      if (type === 'claim' && holder === null && livePose(id)) { holder = id; return true; }
      if (type === 'accept') {
        if (handoff?.to !== id || handoff.from !== holder) return false;
        const from = livePose(holder), to = livePose(id);
        if (!from || !to || distance(from, to) > operatorsRules.handoffMetres || !visible(from, to)) return false;
        if (editorial && active && active.events.length<operatorsRules.maxEvents && inFrame(from,to)) {
          active.events.push({at:Math.round(time-active.start),kind:'camera-handoff',position:to.slice(0,3)});
        }
        stop(time);
        holder = id;
        handoff = null;
        return true;
      }
      if (id !== holder) return false;
      if (type === 'offer' && argument !== id && team.includes(argument)) {
        const from = livePose(holder), to = livePose(argument);
        if (!from || !to || distance(from, to) > operatorsRules.handoffMetres || !visible(from, to)) return false;
        handoff = {from: id, to: argument, expires: time + 3000};
        return true;
      }
      if (type === 'record' && !active && clips.length < operatorsRules.maxClips && livePose(id)) {
        active = {owner: id, start: time, frames: [], events: [], doorTrack: [], doorState:new Map(),
          ...(props && {objectMotion:new Map(), creditedProps:new Set()})};
        recordDoors();
        sample();
        return true;
      }
      if (type === 'stop' && active) { sample(); stop(time); return true; }
      return false;
    },
    captureDoors(stamp) { if (advance(stamp)) recordDoors(); },
    // Only the authoritative mode invokes this, never a socket command.
    signal(kind, position, stamp, animation) {
      if (kind === 'prop-motion' || kind === 'camera-handoff' || (editorial && ['creature','anomaly'].includes(kind)) || !Object.hasOwn(weights, kind) || !validVector(position, [3]) || !advance(stamp) || !active ||
          active.events.length >= operatorsRules.maxEvents || time - (lastSignal.get(kind) ?? -Infinity) < 2500) return false;
      const camera = livePose(holder);
      let recordedAnimation;
      if (animation != null) {
        const {id, emote} = animation;
        const actor = livePose(id);
        if (kind !== 'comedy' || !team.includes(id) || id === holder || !actor ||
            !validId(emote) || !camera || !inFrame(camera, actor) || distance(actor, position) > 1.3) return false;
        recordedAnimation = {id, emote};
      }
      if (!camera || !inFrame(camera, position)) return false;
      active.events.push({at: Math.round(time - active.start), kind, position: position.map(round3),
        ...(recordedAnimation && {animation:recordedAnimation})});
      lastSignal.set(kind, time);
      return true;
    },
    snapshot(id) {
      if (!team.includes(id)) return null;
      return structuredClone({
        version: operatorsRules.version, phase, holder, now: relative(time), deadline: relative(deadline), target,
        recording: active ? {owner: active.owner, elapsed: Math.round(time - active.start)} : null,
        handoff: handoff && [handoff.from, handoff.to].includes(id) ?
          {from: handoff.from, to: handoff.to, expires: relative(handoff.expires)} : null,
        clips: phase === 'review' ? clips.map(({frames, events, doorTrack, objectIds, ...summary}) => ({...summary, reviewers:opened.get(summary.id)?.size ?? 0})) : [],
        view,
        ...(phase === 'review' && {result:teamResult()}),
      });
    },
    reviewRequest(id, clipId) {
      if (phase !== 'review' || view?.clip !== clipId || !team.includes(id)) return;
      const members = opened.get(clipId) ?? new Set();
      members.add(id);
      opened.set(clipId,members);
    },
    clip(id, clipId) {
      if (!team.includes(id) || phase !== 'review') return null;
      const clip = clips.find(candidate => candidate.id === clipId);
      return clip ? structuredClone(clip) : null;
    },
  };
}

export function sampleOperatorsClip(clip, position) {
  if (clip?.version !== operatorsRules.version || !Number.isFinite(position) || !clip.frames?.length) return null;
  const at = Math.max(0, Math.min(clip.duration, position));
  const index = clip.frames.findIndex(frame => frame.at > at);
  const before = index === -1 ? clip.frames.at(-1) : clip.frames[Math.max(0, index - 1)];
  const after = index === -1 ? before : clip.frames[index];
  const ratio = before.at === after.at ? 0 : (at - before.at) / (after.at - before.at);
  function lerp(a, b) {
    return a.map((n, i) => i === 3 ? angle(0, n + ratio * angle(n, b[i])) : n + ratio * (b[i] - n));
  }
  const future = new Map(after.actors.map(([id, pose, motion]) => [id, {pose, motion}]));
  let doors;
  if (clip.doorTrack?.length) {
    const state = new Map();
    let known = true;
    for (const entry of clip.doorTrack) {
      if (entry.at > at) break;
      if (!entry.delta) { known = false; break; }
      for (const [id, side] of entry.delta) {
        if (side === 0) state.delete(id); else state.set(id, side);
      }
    }
    if (known) doors = [...state];
  }
  const objectIds = clip.objectIds ?? [];
  const objectNext = new Map((after.objects ?? []).map(([id,p,q])=>[id,{p,q}]));
  const objects = before.objects?.map(([id,p,q])=>{
    const next = objectNext.get(id);
    if (!next) return [id,[...p],[...q]];
    const sameHemisphere = q.reduce((sum,n,i)=>sum+n*next.q[i],0) >= 0 ? 1 : -1;
    const pose = q.map((n,i)=>n + ratio*(next.q[i]*sameHemisphere-n));
    const length = Math.hypot(...pose) || 1;
    return [id,p.map((n,i)=>n+ratio*(next.p[i]-n)),pose.map(n=>n/length)];
  });
  return {
    at, clipId:clip.id, camera: lerp(before.camera, after.camera),
    doors,
    ...(before.objects !== undefined && {propTrack:true,objectIds:[...objectIds],objects:objects ?? []}),
    ...(validApparition(before.apparition) && at-before.at<=350 && {apparition:[...before.apparition]}),
    actors: before.actors.map(([id, pose, motion]) => {
      const next = future.get(id);
      const local = next ? lerp(pose, next.pose) : [...pose];
      if (!motion) return [id, local];
      const elapsed = (after.at - before.at) / 1000;
      const nextFeet = next?.motion?.[0] ?? motion[0];
      const speed = elapsed > 0 && next ? Math.min(7,Math.hypot(next.pose[0]-pose[0],next.pose[2]-pose[2]) / elapsed) : 0;
      return [id, local, {feet:motion[0] + (nextFeet-motion[0])*ratio, flags:motion[1], speed}];
    }),
    events: clip.events.filter(event => event.at <= at).map(event => ({...event, position: [...event.position], ...(event.animation && {animation:{...event.animation}})})),
  };
}
