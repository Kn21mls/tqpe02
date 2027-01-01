import {Vector3} from 'three';
import {createOperatorsRoomRules} from './room-operators.js';
import {operatorsRules} from './operators-round.js';
import {createSchoolInteractions} from './room-school.js';
import {poseAirborne, poseCrouched} from './room-snapshots.js';
import {emoteIds} from './student.js';
import {validateOperatorsReview} from './school-review.js';

const standing = 1.62, crouching = .92;

export function createSchoolOperatorsRoomRules({arena, hit, interactions, operatorsAssignment = false, map}) {
  const screening = operatorsAssignment && map?.operatorsReview ? validateOperatorsReview(map.operatorsReview) : null;
  const school = createSchoolInteractions(interactions, hit);
  const groundProbe = new Vector3(), down = new Vector3(0, -1, 0);
  const origin = new Vector3(), target = new Vector3();
  const starts = [];
  // Frame a standing teammate and the peak of a jump at the same time.
  // Reuse walkable nodes within handoff range, never invent a point on a wall.
  const anchor = arena.nodes[0]?.position;
  if (screening && anchor) {
    const partner = arena.nodes.find(({position:p}) => {
      const distance = anchor.distanceTo(p);
      if (Math.abs(p.y-anchor.y) > .12 || distance < 2 || distance > operatorsRules.handoffMetres - .05) return false;
      for (const height of [standing, .9]) {
        origin.copy(anchor).y += height;
        target.copy(p).y += height;
        if (!school.visible({}, origin, target)) return false;
      }
      return true;
    });
    if (partner) starts.push(anchor, partner.position);
  }
  const facing = starts.length === 2;
  for (const {position} of arena.nodes) {
    if (starts.every(p => p.distanceToSquared(position) >= .85 ** 2)) starts.push(position);
    if (starts.length === 4) break;
  }
  if (starts.length < 4) throw new Error('Operators requires four safe navigation starts');
  const motion = new WeakMap();
  const doorCenters = new Map((interactions?.doors ?? []).map(({key,center}) => [key,center]));


  function start(room, player) {
    if (!player.operatorsSpawn) {
      const used = new Set([...room.players.values()].filter(p => p !== player).map(p => p.operatorsSlot));
      player.operatorsSlot = starts.findIndex((_, index) => !used.has(index));
      const point = starts[player.operatorsSlot];
      if (!point) return null;
      const other = facing && starts[1 - player.operatorsSlot];
      const yaw = other ? Math.atan2(point.x - other.x, point.z - other.z) : -Math.PI / 2;
      player.operatorsSpawn = [point.x, point.y, point.z, yaw];
    }
    return player.operatorsSpawn;
  }

  const floorAt = ([x, y, z]) => hit(groundProbe.set(x, y + .24, z), down, 1.45)?.point;
  const rules = createOperatorsRoomRules({
    operatorsAssignment, manifest:map?.version,
    visible(from, to, room) { return school.visible(room.game, origin.fromArray(from), target.fromArray(to)); },
    cameraPose([x, y, z, yaw], body, id, pitch) {
      return pitch === undefined ? null : [x, y + (body & poseCrouched ? crouching : standing), z, yaw, pitch];
    },
    school: {
      findWitness(room, camera, subject) {
        if (room.game.operatorsWave4 && starts.some(p => Math.hypot(camera[0]-p.x,camera[2]-p.z)<4)) return;
        const dx = subject[0]-camera[0], dz = subject[2]-camera[2], distance = Math.hypot(dx,dz);
        if (distance < .65) return;
        const x = dx/distance, z = dz/distance;
        // Leave a clear silhouette beside the subject, never inside a desk,
        // a closed door, under the floor or on another storey.
        for (const behind of [4.8, 3.3, 2.1]) for (const offset of [1.25,-1.25,.86,-.86]) {
          const side = room.game.operatorsWave4 && room.game.shotSeed % 2 ? -offset : offset;
          const px = subject[0]+behind*x-side*z, pz = subject[2]+behind*z+side*x;
          const floor = floorAt([px, subject[1] - .85, pz]);
          if (!floor || Math.abs(subject[1]-floor.y-1.3) > .57 || !arena.contains(px,pz,floor.y)) continue;
          const y = floor.y;
          if ([...room.players.values()].some(p=>p.pose && Math.hypot(p.pose[0]-px,p.pose[2]-pz)<.95)) continue;
          if (!school.visible(room.game, origin.fromArray(camera), target.set(px,y+1.5,pz)) ||
              !school.visible(room.game, origin.fromArray(camera), target.set(px,y+.56,pz))) continue;
          if (!school.visible(room.game,origin.set(px,y+.06,pz),target.set(px,y+1.78,pz))) continue;
          if (![[.34,0],[-.34,0],[0,.34],[0,-.34]].every(([a,b]) =>
            school.visible(room.game,origin.set(px,y+.82,pz),target.set(px+a,y+.82,pz+b)))) continue;
          return [px,y,pz];
        }
      },
      acceptPose(room, player, pose, at, {pitch}) {
        if (pitch === undefined || Math.abs(pose[3]) > 3.142 || !['wait', 'filming'].includes(room.game.phase)) return false;
        const floor = floorAt(pose);
        if (!floor || pose[1] < floor.y - .13 || pose[1] > floor.y + .94 || !arena.contains(pose[0], pose[2], floor.y)) return false;
        const previous = player.pose ?? start(room, player);
        if (!previous) return false;
        origin.fromArray(previous);
        target.fromArray(pose);
        const dt = player.pose ? Math.max(0, Math.min(.42, (at - player.poseAt) / 1000)) : 0;
        if (origin.distanceToSquared(target) > (.40 + dt * 6.5) ** 2) return false;
        if (arena.zoneStep && !arena.zoneStep(previous, pose, floor.y)) return false;
        // Test two body heights. A small packet slack is not clearance to step through a door.
        for (const height of [.32, .88]) {
          if (!school.bodyMotionClear(room.game, origin.fromArray(previous).addScaledVector(down, -height),
            target.fromArray(pose).addScaledVector(down, -height))) return false;
        }
        return true;
      },
      poseAccepted(room, player, at) {
        const floor = floorAt(player.pose);
        if (!floor) return;
        const above = player.pose[1] - floor.y;
        const state = motion.get(player) ?? {jumpHeight: 0, lastJump: -Infinity, groundedAt: -Infinity};
        if (above >= .12 && at - state.groundedAt < 900) {
          state.launchedAt ??= at;
          state.jumpHeight = Math.max(state.jumpHeight, above);
        }
        if (above <= .085) {
          // Score a demonstrated supported-to-air-to-supported pose sequence,
          // not an airborne bit or a client-submitted "stunt" event.
          if (room.game.phase === 'filming' && state.jumpHeight >= .28 &&
              at - state.launchedAt >= 120 && at - state.launchedAt <= 950 && at - state.lastJump > 1500) {
            state.lastJump = at;
            if (!room.game.operatorsWave4 || state.launchedAt >= room.game.startedAt) {
              const height = room.game.operatorsWave4 ? 1.2 : .76;
              rules.signal(room, 'stunt', [player.pose[0], player.pose[1] + height, player.pose[2]], at, player.id);
            }
          }
          state.jumpHeight = 0;
          state.launchedAt = undefined;
          state.groundedAt = at;
        }
        motion.set(player, state);
      },
      emote(room, player, message, at) {
        if (room.game.phase !== 'filming' || !player.pose || at - player.poseAt > 450 ||
            player.body & poseAirborne || !emoteIds.includes(message.emote) || (player.nextOperatorsEmote ?? 0) > at) return null;
        const floor = floorAt(player.pose);
        if (!floor || Math.abs(player.pose[1] - floor.y) > .10) return null;
        player.nextOperatorsEmote = at + 4000;
        return {
          // The hands and torso are the subject. At handoff distance the
          // waist can be just outside the cone even with a centred face.
          position:[player.pose[0], player.pose[1] + 1.2, player.pose[2]],
          animation:{id:player.id, emote:message.emote},
        };
      },
      rematch(room) {
        school.reset(room.game);
        for (const player of room.players.values()) {
          motion.delete(player);
          player.nextOperatorsEmote = 0;
          player.nextSchoolActionAt = 0;
        }
      },
      doors: room => school.snapshot(room.game).doorsOpen,
      doorEvent(key) {
        const center = doorCenters.get(key);
        return center ? [...center] : null;
      },
      door(room, player, message, at) {
        if (!['wait', 'filming'].includes(room.game.phase) || !school.command(room.game, player, message, at, true, room.players)) return false;
        return true;
      },
      snapshot(room, player, at) {
        const spawn = start(room, player);
        const game = room.game;
        const current = player.pose ?? spawn;
        const seat = game.operatorsWave4 && game.phase === 'final' && screening &&
          screening.seats.find(s => s.id === 'seat.305.0' + (game.members.indexOf(player.id)+1));
        return {...school.snapshot(game), ...(seat && {screeningSeat:seat.id}), ...(game.phase === 'wait' ? {lobbySpawn:spawn} : {spawn:current}),
          seconds: game.phase === 'filming' ? Math.max(0, Math.ceil((game.startedAt + operatorsRules.roundMs - at) / 1000)) : 0};
      },
    },
  });
  return rules;
}
