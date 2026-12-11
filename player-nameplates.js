import {Vector3} from 'three';
import {poseCrouched, poseDown} from './room-snapshots.js';

export const nameplateRange = 8;

export function mayShowName(mode, game, self, peer) {
  if (!peer || peer.id === self || !Array.isArray(peer.pose) || peer.pose.length !== 4
      || !peer.pose.every(Number.isFinite) || typeof peer.name !== 'string' || !peer.name.trim()
      || (peer.body & poseDown) || game?.myCover || game?.caught?.includes(self)
      || game?.caught?.includes(peer.id)) return false;
  if (mode === 'chaos') {
    if (game?.phase === 'wait') return !peer.role || peer.role === 'student';
    return game?.phase === 'round' && game.role === 'student' && peer.role === 'student'
      && (game.team === 'blue' || game.team === 'red') && peer.team === game.team;
  }
  // No labels in Hide and Seek, for the Monitor, or while spectating.
  return mode === 'hunt' && game?.phase === 'round' && game.role === 'student' && peer.role === 'student';
}

export function createPlayerNameplates(container, occluder) {
  const nodes = new Map();
  const head = new Vector3(), chest = new Vector3(), direction = new Vector3(), ndc = new Vector3();
  const layer = container.ownerDocument.createElement('div');
  layer.className = 'player-nameplates';
  layer.setAttribute('aria-hidden', 'true');
  container.append(layer);

  function hide() {
    layer.hidden = true;
    for (const {node} of nodes.values()) node.hidden = true;
  }

  function sync(players, mode, game, self) {
    let changed = false;
    const wanted = new Set();
    for (const peer of players) {
      if (!mayShowName(mode, game, self, peer)) continue;
      wanted.add(peer.id);
      let entry = nodes.get(peer.id);
      if (!entry) {
        const node = container.ownerDocument.createElement('span');
        node.hidden = true;
        layer.append(node);
        entry = {node, crouched: false};
        nodes.set(peer.id, entry);
        changed = true;
      }
      const name = peer.name.trim().slice(0, 24);
      const crouched = Boolean(peer.body & poseCrouched);
      if (entry.node.textContent !== name || entry.crouched !== crouched) changed = true;
      if (entry.node.textContent !== name) entry.node.textContent = name;
      entry.crouched = crouched;
    }
    for (const [id, {node}] of nodes) {
      if (!wanted.has(id)) {
        node.remove();
        nodes.delete(id);
        changed = true;
      }
    }
    return changed;
  }

  function blocked(from, to) {
    const distance = direction.subVectors(to, from).length();
    if (distance <= .03) return false;
    direction.multiplyScalar(1 / distance);
    return Boolean(occluder(from, direction, distance - .02)
      // Raycast respects the mesh material; check both faces without changing it.
      || occluder(to, direction.negate(), distance - .02));
  }

  function render(camera, positionOf) {
    layer.hidden = false;
    camera.updateMatrixWorld();
    for (const [id, {node, crouched}] of nodes) {
      const feet = positionOf(id);
      if (!feet) { node.hidden = true; continue; }
      chest.copy(feet).y += crouched ? 1.02 : 1.39;
      head.copy(feet).y += crouched ? 1.42 : 1.86;
      ndc.copy(head).project(camera);
      if (camera.position.distanceToSquared(chest) > nameplateRange ** 2
          || ndc.z <= -1 || ndc.z >= 1 || Math.abs(ndc.x) >= 1 || Math.abs(ndc.y) >= 1
          || blocked(camera.position, chest) || blocked(camera.position, head)) {
        node.hidden = true;
        continue;
      }
      node.style.left = ((1 + ndc.x) * 50).toFixed(2) + '%';
      node.style.top = ((1 - ndc.y) * 50).toFixed(2) + '%';
      node.hidden = false;
    }
  }

  hide();
  return {hide, sync, render, dispose() { nodes.clear(); layer.remove(); }};
}
