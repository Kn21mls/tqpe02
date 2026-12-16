import {phone, lensContains} from './operator-device.js';
import {createShotLedger, takeNotes} from './operators-assignment.js';
// Map- and renderer-independent VHS round. Callers provide accepted world poses
// and gameplay signals; this module never reads a screen, microphone or device.
export const operatorsRules = Object.freeze({
  version: 1, minPlayers: 2, maxPlayers: 4, roundMs: 180_000, clipMs: phone.clipMs,
  sampleMs: 125, reviewLeadMs: 900, maxClips: phone.maxClips, handoffMetres: 2.5, signalRange: 18,
});
// Fixed at admission; reconnects do not make a sealed target easier or harder.
const viewTargets = Object.freeze({2:160, 3:320, 4:500});
const maxDoors = 96, maxDoorChanges = 32;
const weights = Object.freeze({anomaly: 50, creature: 35, stunt: 20, comedy: 12, door: 4});
const round3 = n => Math.round(n * 1000) / 1000;
const validVector = (p, lengths) => Array.isArray(p) && lengths.includes(p.length) &&
  p.every(n => Number.isFinite(n) && Math.abs(n) <= 1000);
const validPose = p => validVector(p, [4, 5]);
const angle = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(id);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const copyPose = p => [round3(p[0]), round3(p[1]), round3(p[2]),
  round3(angle(0, p[3])), round3(Math.max(-Math.PI / 2, Math.min(Math.PI / 2, p[4] ?? 0)))];

export function createOperatorsRound(ids, now, {visible = () => false, doors, archive, findWitness, assignment} = {}) {
  if (!Array.isArray(ids) || ids.length < 2 || ids.length > 4 || new Set(ids).size !== ids.length ||
      !ids.every(validId) || !Number.isFinite(now)) throw new TypeError('Invalid Operators team or clock');
  const team = [...ids];
  const ledger = assignment && createShotLedger(assignment.seed, team);
  const target = ledger?.target ?? {kind:'simulatedViews', amount:viewTargets[team.length]};
  const poses = new Map();
  const clips = [];
  const lastSignal = new Map();
  const covered = new Set();
  const opened = new Map();
  const originalityKey = event => [event.kind, ...event.position.map(value=>Math.floor(value / .75)),
    event.animation?.emote ?? ''].join(':');
  let holder = ids[0], phase = 'filming', active = null, time = now, view = null;
  let handoff = null, device = 'held';
  const deadline = now + operatorsRules.roundMs;
  const relative = stamp => Math.round(stamp - now);
  if (archive) {
    if (archive.version !== operatorsRules.version || !['filming','review'].includes(archive.phase) ||
        !Number.isFinite(archive.time) || archive.time < now || !Array.isArray(archive.clips) ||
        archive.clips.length > operatorsRules.maxClips ||
        archive.clips.some((clip,index) => clip?.id !== index + 1 || clip.version !== operatorsRules.version ||
          !team.includes(clip.owner) || !Number.isFinite(clip.duration) || clip.duration < 500 || clip.duration > operatorsRules.clipMs ||
          !Array.isArray(clip.frames) || clip.frames.length < 2 || clip.frames.length > operatorsRules.clipMs / operatorsRules.sampleMs + 1 ||
          !Array.isArray(clip.events) || clip.events.length > 16 || (clip.doorTrack?.length ?? 0) > maxDoorChanges + 1) ||
        (archive.view && (archive.phase !== 'review' || !archive.clips.some(clip => clip.id === archive.view.clip) ||
          !Number.isFinite(archive.view.at) || archive.view.at < 0 || archive.view.at > relative(archive.time) ||
          (archive.view.delay != null && (!Number.isInteger(archive.view.delay) || archive.view.delay < 0 ||
            archive.view.delay > operatorsRules.reviewLeadMs)) ||
          (archive.view.offset != null && (!Number.isFinite(archive.view.offset) || archive.view.offset < 0 ||
            archive.view.offset > archive.clips.find(clip => clip.id === archive.view.clip).duration)) ||
          !team.includes(archive.view.by)))) throw new TypeError('Invalid Operators archive');
    if (archive.assignment?.v !== assignment?.v || archive.assignment?.seed !== assignment?.seed ||
        archive.assignment?.manifest !== assignment?.manifest) throw new TypeError('Wrong Operators assignment');
    time = archive.time;
    phase = archive.phase;
    clips.push(...structuredClone(archive.clips));
    for (const clip of clips) {
      if (ledger) {
        if (clip.shots !== 1 || clip.manifest !== assignment.manifest ||
            ledger.scoreTake(clip.events, clip.frames, clip.owner) !== clip.score ||
            clip.views !== clip.score * 100) throw new TypeError('Wrong Operators ledger');
      } else for (const event of clip.events) covered.add(originalityKey(event));
    }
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
      let score = 0;
      if (ledger) {
        for (const [i,e] of events.entries()) e.id = assignment.round + ':' + (clips.length + 1) + ':' + (i + 1);
        score = ledger.scoreTake(events,frames,active.owner);
      } else for (const event of events) {
        const key = originalityKey(event);
        event.original = !covered.has(key);
        if (event.original) { covered.add(key); score += weights[event.kind]; }
      }
      const views = ledger ? score * 100 : Math.min(100_000, score * 12 + Math.floor(score ** 1.35));
      clips.push({id: clips.length + 1, version: operatorsRules.version, owner: active.owner, duration, frames, events, score, views,
        ...(ledger && {shots:1, manifest:assignment.manifest}),
        ...(doorTrack.length && {doorTrack})});
    }
    active = null;
  };
  const finish = () => {
    phase = 'review';
    handoff = null;
    holder = null;
  };
  // A reverse shot is earned by trading places, not by passing an idle
  // camera. Each operator has to film the other in a credited take.
  let pair, checked = -1;
  function reverseShots() {
    if (checked === clips.length) return pair;
    checked = clips.length;
    if (pair) return pair;
    const contains = (clip,id) => clip.score > 0 &&
      clip.frames.filter(frame => frame.actors.some(actor => actor[0] === id)).length >= 3;
    for (let i=1; i<clips.length; i++) {
      const second = clips[i];
      for (const first of clips.slice(0,i)) {
        if (first.owner !== second.owner && contains(first, second.owner) && contains(second, first.owner)) {
          pair = [first, second];
          return pair;
        }
      }
    }
  }
  const peakOffset = clip => {
    const peak = clip?.events.filter(e => e.original).sort((a,b) => weights[b.kind] - weights[a.kind])[0];
    return peak ? Math.max(0,peak.at - 1250) : null;
  };
  const advance = stamp => {
    if (!Number.isFinite(stamp) || stamp < time) return false;
    time = stamp;
    if (view?.cut === 1) {
      const shots = reverseShots();
      const span = shots && Math.min(4500, Math.max(1700, shots[0].duration-view.offset));
      const cutAt = view.at + (view.delay ?? 0) + span;
      if (shots && relative(time) >= cutAt) {
        view = {clip:shots[1].id, offset:peakOffset(shots[1]), at:cutAt, by:view.by, cut:2};
      }
    }
    if (handoff && time > handoff.expires) handoff = null;
    if (active && time >= Math.min(active.start + operatorsRules.clipMs, deadline)) {
      stop(Math.min(active.start + operatorsRules.clipMs, deadline));
    }
    if (phase === 'filming' && time >= deadline) {
      finish();
    }
    return true;
  };
  const inFrame = (camera, position) => {
    const dist = distance(camera, position);
    if (dist < .2 || dist > operatorsRules.signalRange) return false;
    return lensContains(camera, position) && visible(camera, position);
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
  // A long uninterrupted two-person shot can reveal a third pupil only
  // on tape. The server picks a real location and never sends it live.
  function holdFrame(camera, actors, elapsed) {
    if (!findWitness) return;
    if (active.witness) {
      const event = active.witness;
      if (ledger && !event.cut && elapsed-event.at < 1800) {
        if (elapsed-active.lastFrame > 260 || !inFrame(camera,event.position)) event.cut = true;
        else event.held = elapsed - event.at;
        active.lastFrame = elapsed;
      }
      return;
    }
    if (active.events.length >= 16) return;
    const subject = actors.find(([id]) => id === active.subject) ?? actors[0];
    if (!subject || subject[0] !== active.subject || elapsed - active.lastFrame > 400) {
      active.subject = subject?.[0];
      active.since = elapsed;
    }
    active.lastFrame = elapsed;
    // The optional anomaly follows an action, not AFK framing. A side
    // passage and subject clearance must exist in the real simulation.
    const delay = ledger ? 2600 + (assignment.seed % 5) * 300 : 3000;
    if (ledger && relative(time) < 12000 + (assignment.seed % 13)*1000) return;
    if (ledger && !active.events.some(e => e.actor === active.subject &&
        (e.kind === 'stunt' || e.kind === 'comedy') && e.at >= active.since &&
        elapsed - e.at >= 500 && elapsed - e.at < 7000)) return;
    if (!subject || elapsed - active.since < delay || elapsed < (active.retry ?? 0) ||
        clips.some(clip => clip.events.some(e => e.witness))) return;
    active.retry = elapsed + 1100;
    const spot = findWitness(camera, subject[1]);
    if (!validVector(spot, [3])) return;
    const position = [spot[0], spot[1]+1.24, spot[2]];
    if (!inFrame(camera, position)) return;
    active.witness = {at:elapsed, kind:'creature', position:position.map(round3),
      ...(ledger && {held:0}),
      witness: [...spot.map(round3), round3(Math.atan2(camera[0]-spot[0], camera[2]-spot[2]))]};
    active.events.push(active.witness);
  }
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
    holdFrame(camera, actors, elapsed);
    active.frames.push({at: elapsed, camera, actors});
  };

  function teamResult() {
    const result = {clips:clips.length, score:0, simulatedViews:0, originalEvents:0,
      repeatedEvents:0, teamRequesters:0, bestClip:null};
    const requesters = new Set();
    let best;
    for (const clip of clips) {
      result.score += clip.score;
      result.simulatedViews += clip.views;
      for (const event of clip.events) {
        if (ledger && !event.original && event.reason !== 'repeat') continue;
        if (event.original === false) result.repeatedEvents++;
        else result.originalEvents++;
      }
      for (const member of opened.get(clip.id) ?? []) requesters.add(member);
      if (!best || clip.score > best.score || (clip.score === best.score && clip.views > best.views)) best = clip;
    }
    result.teamRequesters = requesters.size;
    result.bestClip = best?.id ?? null;
    result.targetReached = ledger ? ledger.met() : result.simulatedViews >= target.amount;
    return result;
  }

  return {
    get phase() { return phase; },
    checkpoint() {
      return structuredClone({version:operatorsRules.version, phase, time, clips, view, ...(ledger && {assignment}),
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
        device = 'held';
        holder = team.find(other => other !== id && livePose(other)) ?? null;
      }
    },
    command(id, type, stamp, argument) {
      if (!team.includes(id) || !advance(stamp)) return false;
      if (phase === 'review') {
        if (type === 'duet') {
          const shots = reverseShots();
          if (!shots) return false;
          view = {clip:shots[0].id, offset:peakOffset(shots[0]), at:relative(time), delay:operatorsRules.reviewLeadMs, by:id, cut:1};
          return true;
        }
        if (type === 'highlight') {
          const offset = peakOffset(clips.find(c => c.id === argument));
          if (offset == null) return false;
          view = {clip:argument, at:relative(time), delay:operatorsRules.reviewLeadMs, by:id, offset};
          return true;
        }
        if (type === 'play' && clips.some(clip => clip.id === argument)) {
          view = {clip: argument, at: relative(time), delay:operatorsRules.reviewLeadMs, by: id};
          return true;
        }
        return false;
      }
      if (type === 'claim' && holder === null && livePose(id)) { holder = id; return true; }
      if (type === 'accept') {
        if (handoff?.to !== id || handoff.from !== holder) return false;
        const from = livePose(holder), to = livePose(id);
        if (!from || !to || distance(from, to) > operatorsRules.handoffMetres || !visible(from, to)) return false;
        stop(time);
        device = 'held';
        holder = id;
        handoff = null;
        return true;
      }
      if (id !== holder) return false;
      if (type === 'device') {
        if (active || handoff || !['stowed','held','raised'].includes(argument)) return false;
        device = argument;
        return true;
      }
      if (type === 'nearest') {
        const from = livePose(id);
        if (!from) return false;
        let nearest = operatorsRules.handoffMetres;
        for (const peer of team) {
          if (peer === id) continue;
          const to = livePose(peer);
          if (!to) continue;
          const range = distance(from, to);
          if (range <= nearest && visible(from, to)) {
            nearest = range;
            argument = peer;
            type = 'offer';
          }
        }
      }
      if (type === 'offer' && argument !== id && team.includes(argument)) {
        const from = livePose(holder), to = livePose(argument);
        if (!from || !to || distance(from, to) > operatorsRules.handoffMetres || !visible(from, to)) return false;
        if (device === 'stowed') device = 'held';
        handoff = {from: id, to: argument, expires: time + 3000};
        return true;
      }
      if (type === 'record' && !active && clips.length < operatorsRules.maxClips && livePose(id)) {
        device = 'raised';
        active = {owner: id, start: time, frames: [], events: [], doorTrack: [], doorState:new Map()};
        recordDoors();
        sample();
        return true;
      }
      if (type === 'stop' && active) { sample(); stop(time); return true; }
      return false;
    },
    captureDoors(stamp) { if (advance(stamp)) recordDoors(); },
    // Only the authoritative mode invokes this, never a socket command.
    signal(kind, position, stamp, animation, participant) {
      if (!Object.hasOwn(weights, kind) || !validVector(position, [3]) || !advance(stamp) || !active ||
          active.events.length >= 16 || time - (lastSignal.get(kind) ?? -Infinity) < 2500) return false;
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
      const actor = recordedAnimation?.id ?? participant;
      if (ledger) {
        if (!['comedy','stunt','door'].includes(kind)) return false;
        if (kind !== 'door') {
          const subject = livePose(actor);
          if (!subject || actor === holder || !team.includes(actor) || distance(subject, position)>1.3 ||
              !inFrame(camera, subject) || kind === 'comedy' && !recordedAnimation) return false;
          if (kind === 'stunt' && !poses.get(actor).motion) return false;
        }
      }
      active.events.push({at: Math.round(time - active.start), kind, position: position.map(round3),
        ...(ledger && kind !== 'door' && {actor}),
        ...(ledger && kind === 'stunt' && {floor:poses.get(actor).motion[0]}),
        ...(recordedAnimation && {animation:recordedAnimation})});
      lastSignal.set(kind, time);
      return true;
    },
    snapshot(id) {
      if (!team.includes(id)) return null;
      // Wire at means start time for old and new viewers. Checkpoints retain
      // the earlier action time so an older Worker can still restore them.
      const {delay = 0, ...playing} = view ?? {};
      return structuredClone({
        version: operatorsRules.version, phase, holder, now: relative(time), deadline: relative(deadline), target,
        device: holder ? device : 'stowed', passing: !!handoff,
        lensPitch: holder && device !== 'stowed' ? livePose(holder)?.[4] ?? 0 : 0,
        takeCount: clips.length,
        ...(ledger && {assignment:ledger.snapshot(livePose(holder),holder)}),
        ...(clips.length >= 2 && reverseShots() && {duet:true}),
        ...(active && findWitness && {framed:active.frames.at(-1)?.actors.length ?? 0,
          locked:!!active.subject && active.lastFrame - active.since >= 3000}),
        recording: active ? {owner: active.owner, elapsed: Math.round(time - active.start)} : null,
        handoff: handoff && [handoff.from, handoff.to].includes(id) ?
          {from: handoff.from, to: handoff.to, expires: relative(handoff.expires)} : null,
        clips: phase === 'review' ? clips.map(({frames, events, doorTrack, ...summary}) => ({...summary,
          ...(ledger && {notes:takeNotes(events)}),
          kinds:[...new Set(events.map(event => event.kind))], reviewers:opened.get(summary.id)?.size ?? 0})) : [],
        view: view ? {...playing, at:playing.at + delay} : null,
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
  return {
    at, clipId:clip.id, camera: lerp(before.camera, after.camera),
    ...(clip.shots === 1 && {manifest:clip.manifest, end:at === clip.duration}),
    doors,
    witness:clip.events.find(event => event.witness && event.at <= at &&
      at-event.at < (event.cut ? event.held : 1800))?.witness?.slice(),
    actors: before.actors.map(([id, pose, motion]) => {
      const next = future.get(id);
      const local = next ? lerp(pose, next.pose) : [...pose];
      if (!motion) return [id, local];
      const elapsed = (after.at - before.at) / 1000;
      const nextFeet = next?.motion?.[0] ?? motion[0];
      const speed = elapsed > 0 && next ? Math.min(7,Math.hypot(next.pose[0]-pose[0],next.pose[2]-pose[2]) / elapsed) : 0;
      return [id, local, {feet:motion[0] + (nextFeet-motion[0])*ratio, flags:motion[1], speed}];
    }),
    events: clip.events.filter(event => event.at <= at).map(event => ({...event, position: [...event.position], ...(event.witness && {witness:[...event.witness]}), ...(event.animation && {animation:{...event.animation}})})),
  };
}
