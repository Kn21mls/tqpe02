import {Vector3} from 'three';
import {roomDoorKeys} from './doors.js';
import {emoteIds} from './student.js';

export function createFreeRoomRules(doors) {
  const anchors = new Map([...roomDoorKeys(doors)].map(([key, hinge]) => [key, hinge.getWorldPosition(new Vector3())]));
  const playerPoint = new Vector3();
  return {
    create: () => ({open: new Set(), revision: 0}),
    snapshot: ({game}) => ({open: [...game.open], revision: game.revision}),
    joinAllowed: () => true,
    command(room, player, message, time) {
      if (!player.pose) return false;
      if (message.type === 'door') {
        const hinge = anchors.get(message.key);
        playerPoint.fromArray(player.pose);
        if (!hinge || playerPoint.distanceToSquared(hinge) > 3.7 ** 2 || (player.nextDoorAt ?? 0) > time) return false;
        player.nextDoorAt = time + 200;
        if (!room.game.open.delete(message.key)) room.game.open.add(message.key);
        room.game.revision++;
        return true;
      }
      let data;
      if (message.type === 'plane') {
        const vector = message.direction;
        if ((player.nextPlaneAt ?? 0) > time || !Array.isArray(vector) || vector.length !== 3 ||
            !vector.every(Number.isFinite) || Math.abs(Math.hypot(...vector) - 1) > .05) return false;
        player.nextPlaneAt = time + 300;
        playerPoint.fromArray(player.pose).y += Math.min(1.53, Math.max(.9, Number(message.eye) || 1.52));
        data = {position: playerPoint.toArray(), direction: vector};
      } else if (message.type === 'emote') {
        if ((player.nextEmoteAt ?? 0) > time || !emoteIds.includes(message.emote)) return false;
        player.nextEmoteAt = time + 450;
        data = {emote: message.emote};
      } else {
        return false;
      }
      room.broadcast({type: 'event', action: message.type, from: player.id, ...data});
      return true;
    },
  };
}
