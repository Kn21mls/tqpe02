import RAPIER from '@dimforge/rapier3d-compat';
import {Box3, BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Line, LineBasicMaterial, Matrix4, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, TorusGeometry, Triangle, Vector3} from 'three';
import {computeBoundsTree} from 'three-mesh-bvh';
import {splitParts} from './doors.js';
import {createItemMesh, schoolItems} from './school-items.js';

const timestep = 1 / 60;
const down = new Vector3(0, -1, 0);
// The room budget from G10: never simulate more than two dozen loose bodies.
const maxBodies = 24;
let ready;

function trianglesInZone(mesh, matrix, zone, alreadyLoaded) {
  const {geometry} = mesh;
  const position = geometry.attributes.position;
  const index = geometry.index;
  const triangle = new Triangle();
  const vertices = [], indices = [], remap = new Map();
  function append(i) {
    const a = index ? index.getX(i) : i;
    const b = index ? index.getX(i + 1) : i + 1;
    const c = index ? index.getX(i + 2) : i + 2;
    triangle.a.fromBufferAttribute(position, a).applyMatrix4(matrix);
    triangle.b.fromBufferAttribute(position, b).applyMatrix4(matrix);
    triangle.c.fromBufferAttribute(position, c).applyMatrix4(matrix);
    if (!zone.intersectsTriangle(triangle) || alreadyLoaded?.intersectsTriangle(triangle)) return;
    for (const [id, point] of [[a, triangle.a], [b, triangle.b], [c, triangle.c]]) {
      if (!remap.has(id)) {
        remap.set(id, vertices.length / 3);
        vertices.push(point.x, point.y, point.z);
      }
      indices.push(remap.get(id));
    }
  }
  if (geometry.boundsTree) {
    const nodeBounds = new Box3();
    geometry.boundsTree.shapecast({
      intersectsBounds: box => zone.intersectsBox(nodeBounds.copy(box).applyMatrix4(matrix)),
      intersectsTriangle: (_triangle, index) => { append(index * 3); return false; },
    });
  } else {
    for (let i = 0; i + 2 < (index?.count ?? position.count); i += 3) append(i);
  }
  return indices.length && RAPIER.ColliderDesc.trimesh(new Float32Array(vertices), new Uint32Array(indices), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES);
}

export function preparePhysics() {
  return ready ??= RAPIER.init().catch(error => { ready = null; throw error; });
}

export function createSchoolPhysics({scene, meshes, doors, camera, hit, onBasket, onImpact, onHit, onThrow, onPlane}) {
  const world = new RAPIER.World({x: 0, y: -9.81, z: 0});
  world.timestep = timestep;
  const zone = new Box3().setFromCenterAndSize(camera.position, new Vector3(30, 12, 30));
  const props = new Map(), sources = new Map(), doorBodies = [];
  const look = new Vector3(), target = new Vector3(), force = new Vector3(), velocity = new Vector3();
  const bounds = new Box3(), transform = new Matrix4();
  const doorSize = new Vector3(), doorScale = new Vector3();
  const quaternion = new Quaternion();
  const right = new Vector3();
  const pocket = [], hand = new Group(), grip = new Vector3(), fromHand = new Vector3();
  const sleeve = new Mesh(new BoxGeometry(.084, .086, .31), new MeshStandardMaterial({color: 0x343840}));
  sleeve.position.set(.028, -.048, .16);
  sleeve.rotation.y = -.14;
  const palm = new Mesh(new SphereGeometry(.046, 10, 6), new MeshStandardMaterial({color: 0xab7960}));
  palm.scale.set(.75, .56, 1.18);
  palm.position.set(0, -.031, .028);
  hand.add(sleeve, palm);
  hand.visible = false;
  camera.add(hand);
  let held, pushing, carryDistance, chargeAt, toss, blockedTime = 0, accumulator = 0;
  let impactAt = 0, hitAt = 0;
  let dirty = false;
  const fixtures = [];
  const patch = {region: null, colliders: [], doors: []};
  const strokes = [];
  const chalk = new LineBasicMaterial({color: 0xf1deac});
  let stroke;

  function panFor(point) {
    camera.updateMatrixWorld();
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    const x = point.x - camera.position.x, z = point.z - camera.position.z;
    const distance = Math.hypot(x, z) || 1;
    return Math.max(-1, Math.min(1, (x * right.x + z * right.z) / distance));
  }

  function draw() {
    camera.getWorldDirection(look);
    const contact = hit(camera.position, look, 1.9);
    if (!contact || !/chalkboard|whiteboard/.test(contact.object.material?.name)) {
      stroke = null;
      return false;
    }
    const point = contact.point.clone().addScaledVector(look, -.007);
    if (stroke?.points.at(-1).distanceToSquared(point) < .0004) return false;
    if (!stroke || stroke.board !== contact.object || stroke.points.length >= 96 ||
        stroke.points.at(-1).distanceToSquared(point) > .09) {
      const line = new Line(new BufferGeometry(), chalk);
      stroke = {board: contact.object, line, points: []};
      strokes.push(line);
      scene.add(line);
      if (strokes.length > 256) {
        const old = strokes.shift();
        scene.remove(old);
        old.geometry.dispose();
      }
    }
    stroke.points.push(point);
    stroke.line.geometry.dispose();
    stroke.line.geometry = new BufferGeometry().setFromPoints(stroke.points);
    return true;
  }

  function addProp(mesh, centre, shape, mass, restitution, name = '', item = null) {
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(centre.x, centre.y, centre.z).setCcdEnabled(true)
      .setLinearDamping(item?.drag ?? .18).setAngularDamping(item ? .54 : .38)
      .setGravityScale(item?.gravity ?? 1).setCanSleep(true));
    const collider = world.createCollider(shape.setMass(mass).setFriction(.68).setRestitution(restitution), body);
    const prop = {
      body, collider, mesh, mass, name, item, home: centre.clone(),
      calm: 0, speed: 0,
    };
    props.set(mesh, prop);
    mesh.position.copy(centre);
    scene.add(mesh);
    mesh.updateMatrixWorld(true);
    meshes.push(mesh);
    return prop;
  }

  const candidates = [];
  for (const mesh of meshes) {
    if (mesh.isInstancedMesh || !mesh.geometry.index || !/chair_beech|desk_laminate|wood_desk|table_white/.test(mesh.material?.name)) continue;
    for (const part of splitParts(mesh)) {
      const box = part.bounds.clone().applyMatrix4(mesh.matrixWorld);
      if (!zone.containsBox(box)) continue;
      const size = box.getSize(new Vector3());
      if (Math.min(size.x, size.y, size.z) < .12 || Math.max(size.x, size.y, size.z) > 2.4) continue;
      const centre = box.getCenter(new Vector3());
      candidates.push({part, centre, size, distance: centre.distanceToSquared(camera.position)});
    }
  }

  candidates.sort((a, b) => a.distance - b.distance);
  for (const {part, centre, size} of candidates.slice(0, 20)) {
    if (props.size >= maxBodies) break;
    const {mesh} = part;
    const positions = [];
    for (const point of part.points) positions.push(...point.clone().applyMatrix4(mesh.matrixWorld).sub(centre));
    const shape = RAPIER.ColliderDesc.convexHull(new Float32Array(positions));
    if (!shape) continue;
    const geometry = new BufferGeometry();
    const indices = [...new Set(part.triangles)];
    const remap = new Map(indices.map((id, local) => [id, local]));
    for (const [name, attribute] of Object.entries(mesh.geometry.attributes)) {
      const values = [];
      for (const id of indices) {
        for (let component = 0; component < attribute.itemSize; component++) values.push(attribute.getComponent(id, component));
      }
      geometry.setAttribute(name, new Float32BufferAttribute(values, attribute.itemSize));
    }
    geometry.setIndex(part.triangles.map(id => remap.get(id)));
    geometry.applyMatrix4(mesh.matrixWorld).translate(-centre.x, -centre.y, -centre.z);
    const visual = new Mesh(geometry, mesh.material);
    const chair = /chair/.test(mesh.material.name);
    addProp(visual, centre, shape, chair ? 4.5 : size.x * size.z > .9 ? 24 : 14, .12, mesh.material.name);
    if (!sources.has(mesh)) sources.set(mesh, {original: mesh.geometry, removed: new Set()});
    // splitParts retains the index order of each connected component.
    const removed = sources.get(mesh).removed;
    for (let i = 0; i < part.triangles.length; i += 3) removed.add(part.triangles.slice(i, i + 3).join(','));
  }
  for (const [mesh, source] of sources) {
    const index = source.original.index;
    const kept = [];
    for (let i = 0; i < index.count; i += 3) {
      const face = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      if (!source.removed.has(face.join(','))) kept.push(...face);
    }
    mesh.geometry = source.original.clone();
    mesh.geometry.setIndex(kept);
    mesh.geometry.boundsTree = kept.length ? computeBoundsTree.call(mesh.geometry) : null;
  }

  function loadGeometry(region, staticColliders, movableDoors, alreadyLoaded = null) {
    const instance = new Matrix4();
    const fullLeaf = new Box3(new Vector3(-1e4, -1e4, -1e4), new Vector3(1e4, 1e4, 1e4));
    for (const mesh of meshes) {
      if (props.has(mesh)) continue;
      const {geometry} = mesh;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const hinge = doors.get(mesh);
      if (hinge) {
        const position = hinge.getWorldPosition(new Vector3());
        if (!region.containsPoint(position) || alreadyLoaded?.containsPoint(position)) continue;
        const inverse = transform.copy(hinge.matrixWorld).invert().multiply(mesh.matrixWorld);
        const descriptor = trianglesInZone(mesh, inverse, fullLeaf);
        if (!descriptor) continue;
        const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()
          .setTranslation(...position).setRotation(hinge.getWorldQuaternion(quaternion)));
        world.createCollider(descriptor, body);
        movableDoors.push({hinge, body});
        continue;
      }
      for (let i = 0; i < (mesh.isInstancedMesh ? mesh.count : 1); i++) {
        if (mesh.isInstancedMesh) {
          mesh.getMatrixAt(i, instance);
          transform.multiplyMatrices(mesh.matrixWorld, instance);
        } else transform.copy(mesh.matrixWorld);
        if (!bounds.copy(geometry.boundingBox).applyMatrix4(transform).intersectsBox(region)) continue;
        const collider = trianglesInZone(mesh, transform, region, alreadyLoaded);
        if (collider) {
          const attached = world.createCollider(collider.setFriction(.77));
          if (staticColliders) staticColliders.push(attached);
        }
      }
    }
  }
  loadGeometry(zone, null, doorBodies);

  function prepareThrowArea() {
    const point = camera.position;
    const central = region => region && point.x > region.min.x + 7 && point.x < region.max.x - 7 &&
      point.z > region.min.z + 7 && point.z < region.max.z - 7 &&
      point.y > region.min.y + 2 && point.y < region.max.y - 2;
    if (central(zone) || central(patch.region)) return;
    for (const collider of patch.colliders) world.removeCollider(collider, false);
    for (const {body} of patch.doors) world.removeRigidBody(body);
    patch.colliders.length = patch.doors.length = 0;
    patch.region = new Box3().setFromCenterAndSize(point, new Vector3(30, 12, 30));
    loadGeometry(patch.region, patch.colliders, patch.doors, zone);
  }

  const forward = camera.getWorldDirection(look).setY(0).normalize();
  const floor = hit(target.copy(camera.position).add(forward), down, 2.5);
  const ballMaterial = new MeshStandardMaterial({color: 0xb55324, roughness: .82});
  const rimMaterial = new MeshStandardMaterial({color: 0x9e3628, roughness: .46});
  const ball = floor && addProp(new Mesh(new SphereGeometry(.12, 20, 12), ballMaterial),
    floor.point.clone().add(new Vector3(0, .15, 0)), RAPIER.ColliderDesc.ball(.12), .62, .72, 'ball');
  const up = new Vector3(0, 1, 0);
  let rim, base, hoopHeading;
  if (floor) for (const angle of [0, .55, -.55, 1.1, -1.1, 1.65, -1.65, Math.PI]) {
    const heading = forward.clone().applyAxisAngle(up, angle);
    if (hit(camera.position, heading, 4.2)) continue;
    const candidate = hit(target.copy(camera.position).addScaledVector(heading, 3.9), down, 2.5);
    if (!candidate || Math.abs(candidate.point.y - floor.point.y) > .2) continue;
    if (hit(target.copy(candidate.point).addScaledVector(up, .1), up, 3.05)) continue;
    base = candidate.point;
    rim = base.clone().addScaledVector(heading, -.46);
    hoopHeading = heading;
    break;
  }
  let baskets = 0, previousBallY;
  if (rim) {
    rim.y = base.y;
    rim.y += 2.65;
    const ring = new Mesh(new TorusGeometry(.225, .016, 8, 32), rimMaterial);
    ring.rotation.x = Math.PI / 2;
    ring.position.copy(rim);
    fixtures.push(ring);
    scene.add(ring);
    for (let i = 0; i < 20; i++) {
      const angle = i * Math.PI / 10;
      world.createCollider(RAPIER.ColliderDesc.ball(.024).setTranslation(
        rim.x + Math.cos(angle) * .225, rim.y, rim.z + Math.sin(angle) * .225));
    }
    const board = new Mesh(new BoxGeometry(.95, .52, .045), new MeshStandardMaterial({color: 0xd6d5ca}));
    board.position.copy(rim).addScaledVector(hoopHeading, .28).y += .22;
    board.rotation.y = Math.atan2(hoopHeading.x, hoopHeading.z);
    world.createCollider(RAPIER.ColliderDesc.cuboid(.475, .26, .0225)
      .setTranslation(...board.position).setRotation(board.quaternion));
    fixtures.push(board);
    scene.add(board);
    const stand = new Mesh(new BoxGeometry(.08, 2.85, .08), rimMaterial);
    stand.position.copy(base).y += 1.425;
    fixtures.push(stand);
    scene.add(stand);
    world.createCollider(RAPIER.ColliderDesc.cuboid(.04, 1.425, .04).setTranslation(...stand.position));
  }
  const player = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()
    .setTranslation(camera.position.x, camera.position.y - .72, camera.position.z));
  world.createCollider(RAPIER.ColliderDesc.capsule(.38, .26), player);

  function release() {
    if (held?.item) {
      held.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      held.collider.setEnabled(true);
      held.body.recomputeMassPropertiesFromColliders();
      held.mesh.visible = true;
      meshes.push(held.mesh);
    }
    held = null;
    pushing = null;
    chargeAt = null;
    toss = null;
    hand.visible = false;
    blockedTime = 0;
  }

  function finishPlane(prop) {
    if (!prop.launch) return;
    const point = prop.body.translation();
    onPlane?.(Math.hypot(point.x - prop.launch.x, point.z - prop.launch.z));
    prop.launch = null;
    prop.body.setGravityScale(1, true);
  }

  function discard(prop) {
    if (prop === held) release();
    finishPlane(prop);
    props.delete(prop.mesh);
    pocket.splice(pocket.indexOf(prop), 1);
    meshes.splice(meshes.indexOf(prop.mesh), 1);
    scene.remove(prop.mesh);
    prop.mesh.geometry.dispose();
    prop.mesh.material.dispose();
    world.removeRigidBody(prop.body);
  }

  function placeInHand(prop) {
    held = prop;
    const index = meshes.indexOf(prop.mesh);
    if (index !== -1) meshes.splice(index, 1);
    prop.collider.setEnabled(false);
    prop.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    prop.body.setLinvel({x: 0, y: 0, z: 0}, false);
    prop.body.setAngvel({x: 0, y: 0, z: 0}, false);
    moveHand(performance.now());
  }

  function moveHand(now) {
    const charge = chargeAt == null ? 0 : Math.min(1, (now - chargeAt) / 800);
    const swing = toss ? Math.min(1, toss.elapsed / .125) : 0;
    const reach = toss ? Math.sin(swing * Math.PI / 2) : 0;
    grip.set(.26 + charge * .055 - reach * .13, -.26 - charge * .043 + reach * .13, -.55 + charge * .17 - reach * .20);
    fromHand.copy(grip).applyQuaternion(camera.quaternion);
    const obstacle = hit(camera.position, target.copy(fromHand).normalize(), fromHand.length() + .07);
    const distance = fromHand.length();
    const clearance = obstacle && obstacle.object !== held.mesh ? Math.max(0, obstacle.distance - .07) : distance;
    grip.multiplyScalar(Math.min(1, clearance / distance));
    hand.position.copy(grip);
    hand.rotation.set(-.12 - charge * .38 + reach * .48, -.17 - charge * .3, .14);
    const visible = clearance > .2;
    if (hand.visible !== visible) dirty = true;
    hand.visible = visible;
    held.mesh.visible = hand.visible;
    target.copy(grip).applyQuaternion(camera.quaternion).add(camera.position);
    quaternion.copy(camera.quaternion).multiply(hand.quaternion);
    if (!held.mesh.position.equals(target) || Math.abs(held.mesh.quaternion.dot(quaternion)) < .99999999) dirty = true;
    held.body.setTranslation(target, false);
    held.body.setRotation(quaternion, false);
    held.mesh.position.copy(target);
    held.mesh.quaternion.copy(quaternion);
    held.mesh.updateMatrixWorld(true);
    return clearance;
  }

  function startPush(prop) {
    const point = prop.body.translation();
    pushing = {
      prop, cooldown: 0, until: .32,
      pulling: Math.hypot(point.x - camera.position.x, point.z - camera.position.z) > 2.6,
    };
    prop.body.wakeUp();
  }

  // The door leaf must not sweep through furniture. The weight threshold keeps the ball harmless.
  function doorBlocked(hinge) {
    const leaf = hinge.userData.leafBounds;
    if (!leaf) return false;
    hinge.updateWorldMatrix(true, false);
    hinge.getWorldScale(doorScale);
    leaf.getSize(doorSize).multiply(doorScale);
    const shape = new RAPIER.Cuboid(Math.abs(doorSize.x) / 2, Math.abs(doorSize.y) / 2, Math.abs(doorSize.z) / 2);
    const centre = hinge.localToWorld(leaf.getCenter(target));
    hinge.getWorldQuaternion(quaternion);
    for (const {mass, collider} of props.values()) {
      if (mass >= 2 && collider.intersectsShape(shape, centre, quaternion)) return true;
    }
    return false;
  }

  return {
    cancelCharge() { chargeAt = null; toss = null; },
    stopDrawing() { stroke = null; },
    draw,
    doorBlocked,
    equip(id) {
      const item = schoolItems[id];
      if (!item || toss) return false;
      if (held?.item && !held.launched) discard(held);
      else release();
      while (props.size >= maxBodies && pocket.length) discard(pocket[0]);
      if (props.size >= maxBodies) return false;
      prepareThrowArea();
      const mesh = createItemMesh(id);
      const [x, y, z] = item.size;
      const shape = id === 'tennis' || id === 'apple' || id === 'paper'
        ? RAPIER.ColliderDesc.ball(x / 2)
        : RAPIER.ColliderDesc.cuboid(x / 2, y / 2, z / 2);
      const prop = addProp(mesh, camera.position, shape, item.mass, item.bounce, id, item);
      pocket.push(prop);
      placeInHand(prop);
      return true;
    },
    canDraw() {
      if (held?.name !== 'chalk') return false;
      const contact = hit(camera.position, camera.getWorldDirection(look), 1.9);
      return /chalkboard|whiteboard/.test(contact?.object.material?.name ?? '');
    },
    aim() {
      camera.getWorldDirection(look);
      const contact = hit(camera.position, look, 1.9);
      const prop = props.get(contact?.object);
      return prop ? {name: prop.name, mass: prop.mass, heavy: prop.mass > 20} : null;
    },
    heldInfo() {
      if (!held) return pushing
        ? {name: pushing.prop.name, mass: pushing.prop.mass, heavy: true, charge: 0}
        : null;
      return {
        name: held.name, mass: held.mass, heavy: false, charging: chargeAt != null && !toss,
        charge: chargeAt == null ? 0 : Math.min(1, (performance.now() - chargeAt) / 800),
      };
    },
    // Used by the debug overlay and by the Playwright smoke test.
    stats() {
      let sleeping = 0;
      for (const prop of props.values()) if (prop.body.isSleeping()) sleeping++;
      return {bodies: props.size, sleeping, holding: held?.name ?? pushing?.prop.name ?? null};
    },
    grab(gravity) {
      if (held || pushing) { release(); return true; }
      camera.getWorldDirection(look);
      const contact = hit(camera.position, look, gravity ? 4 : 1.9);
      const prop = props.get(contact?.object);
      if (!prop) return false;
      prop.body.wakeUp();
      if (prop.mass > 20) {
        startPush(prop);
        return true;
      }
      if (prop.item) {
        finishPlane(prop);
        placeInHand(prop);
      } else {
        carryDistance = prop.mass <= 5 ? 1.15 : 1.48;
        held = prop;
      }
      return true;
    },
    charge(time) {
      if (!held || held.mass > 5 || chargeAt != null || toss) return false;
      chargeAt = time;
      return true;
    },
    throw(time) {
      if (!held || chargeAt == null || toss) return;
      camera.getWorldDirection(look);
      const power = Math.min(1, Math.max(0, (time - chargeAt) / 800));
      if (held.item) {
        toss = {elapsed: 0, power};
        return;
      }
      const speed = 2 + power * 5;
      held.body.wakeUp();
      held.body.applyImpulse(look.multiplyScalar(speed * held.mass), true);
      onThrow?.({pan: panFor(held.body.translation()), speed});
      release();
    },
    update(dt, eye, pushHeld = false) {
      accumulator = Math.min(accumulator + dt, .08);
      dirty = false;
      const now = performance.now();
      if (held?.item) {
        if (toss) toss.elapsed += dt;
        const clearance = moveHand(now);
        if (toss && toss.elapsed >= .125) {
          if (clearance < .39) {
            chargeAt = null;
            toss = null;
          } else {
            prepareThrowArea();
            const prop = held;
            const speed = prop.item.speed * (.26 + .74 * toss.power);
            const heading = camera.getWorldDirection(look);
            if (prop.name === 'plane') {
              prop.launch = prop.mesh.position.clone();
              prop.body.setGravityScale(prop.item.gravity, true);
              prop.lifetime = 5;
              onPlane?.();
            }
            prop.mesh.visible = true;
            prop.launched = true;
            release();
            heading.y += prop.name === 'plane' ? .06 : .12;
            prop.body.setLinvel(heading.normalize().multiplyScalar(speed), true);
            if (prop.name !== 'plane') prop.body.setAngvel({x: 4 + speed, y: -3, z: 2}, true);
            onThrow?.({pan: panFor(prop.body.translation()), speed});
          }
        }
      }
      for (const movable of [doorBodies, patch.doors]) {
        for (const {hinge, body} of movable) {
          body.setNextKinematicTranslation(hinge.getWorldPosition(target));
          body.setNextKinematicRotation(hinge.getWorldQuaternion(quaternion));
        }
      }
      target.copy(camera.position).y -= eye * .46;
      player.setNextKinematicTranslation(target);
      if (pushing) {
        const {prop} = pushing;
        pushing.until = Math.max(0, pushing.until - dt);
        const point = prop.body.translation();
        const distance = Math.hypot(point.x - camera.position.x, point.z - camera.position.z);
        const far = distance > 2.6;
        if (!far && !pushHeld && pushing.until <= 0) pushing = null;
        else if (far && !pushing.pulling) pushing = null;
        else if (far && !pushHeld) pushing = null;
        else if ((pushing.cooldown -= dt) <= 0) {
          camera.getWorldDirection(look);
          prop.body.wakeUp();
          if (far) {
            // A gravity grab from across the room pulls the furniture one step closer.
            prop.body.applyImpulse(look.multiplyScalar(prop.mass * .45), true);
          } else {
            look.y = 0;
            if (look.lengthSq() > .01) {
              velocity.copy(prop.body.linvel());
              velocity.y = 0;
              if (velocity.length() < 1.5) {
                look.normalize();
                force.copy(look).multiplyScalar(1.5).sub(velocity).clampLength(0, .52);
                prop.body.applyImpulse(force.multiplyScalar(prop.mass), true);
              }
            }
          }
          pushing.cooldown = .11;
        }
      }
      while (accumulator >= timestep) {
        if (held && !held.item) {
          camera.getWorldDirection(look);
          const obstacle = hit(camera.position, look, carryDistance + .14);
          if (obstacle && obstacle.object !== held.mesh) blockedTime += timestep;
          else blockedTime = 0;
          if (blockedTime > .4) release();
          if (held) {
            target.copy(camera.position).addScaledVector(look, carryDistance);
            force.subVectors(target, held.body.translation()).multiplyScalar(78)
              .addScaledVector(velocity.copy(held.body.linvel()), -17);
            force.y += 9.81;
            held.body.applyImpulse(force.clampLength(0, 45).multiplyScalar(held.mass * timestep), true);
          }
        }
        for (const prop of props.values()) {
          const v = prop.body.linvel();
          prop.speed = Math.hypot(v.x, v.y, v.z);
        }
        world.step();
        for (const prop of props.values()) {
          if (prop === held || prop === pushing?.prop) continue;
          const v = prop.body.linvel();
          const speed = Math.hypot(v.x, v.y, v.z);
          const lost = prop.speed - speed;
          if (prop.launch && (lost > .65 || (prop.lifetime -= timestep) <= 0)) finishPlane(prop);
          if (prop.speed > (prop.item ? 1.6 : 3) && lost > (prop.item ? .75 : 2.4) && now - impactAt > 90) {
            impactAt = now;
            onImpact?.(Math.min(1, lost / 7), panFor(prop.body.translation()), prop.item?.tone);
          }
          if (speed < 3 || prop.mass < 2 || now - hitAt < 1200) continue;
          const point = prop.body.translation();
          const dx = point.x - camera.position.x;
          const dy = point.y - (camera.position.y - eye * .55);
          const dz = point.z - camera.position.z;
          if (dx * dx + dy * dy + dz * dz > .55 ** 2) continue;
          hitAt = now;
          onHit?.(Math.min(1, speed / 7), panFor(point));
        }
        if (ball && rim) {
          const position = ball.body.translation();
          if (held !== ball && previousBallY > rim.y && position.y <= rim.y &&
              Math.hypot(position.x - rim.x, position.z - rim.z) < .103) onBasket?.(++baskets);
          previousBallY = position.y;
        }
        accumulator -= timestep;
      }
      for (const prop of props.values()) {
        if (prop === held && prop.item) continue;
        const {body, mesh} = prop;
        let position = body.translation();
        const activeFloor = Math.min(zone.min.y, patch.region?.min.y ?? Infinity);
        if (prop.item && prop !== held && position.y < activeFloor - 2) {
          discard(prop);
          continue;
        }
        if (position.y < zone.min.y - 2) {
          if (held === prop || pushing?.prop === prop) release();
          body.setTranslation(prop.home, true);
          body.setRotation({x: 0, y: 0, z: 0, w: 1}, true);
          body.setLinvel({x: 0, y: 0, z: 0}, true);
          body.setAngvel({x: 0, y: 0, z: 0}, true);
          position = body.translation();
        }
        const rotation = body.rotation();
        if (mesh.position.equals(position) && mesh.quaternion.dot(rotation) > .99999999) continue;
        mesh.position.copy(position);
        mesh.quaternion.copy(rotation);
        mesh.updateMatrixWorld(true);
        dirty = true;
      }
      // Bodies settle: once calm they sleep until a grab, a throw or a collision wakes them.
      for (const prop of props.values()) {
        if (prop === held || prop === pushing?.prop || prop.body.isSleeping()) continue;
        const v = prop.body.linvel(), a = prop.body.angvel();
        if (Math.hypot(v.x, v.y, v.z) < .06 && Math.hypot(a.x, a.y, a.z) < .12) {
          prop.calm += dt;
          if (prop.calm > 1.2) prop.body.sleep();
        } else prop.calm = 0;
      }
      return dirty;
    },
    dispose() {
      release();
      for (const prop of [...pocket]) discard(prop);
      camera.remove(hand);
      for (const mesh of hand.children) { mesh.geometry.dispose(); mesh.material.dispose(); }
      for (const mesh of props.keys()) {
        meshes.splice(meshes.indexOf(mesh), 1);
        scene.remove(mesh);
        mesh.geometry.dispose();
      }
      for (const [mesh, {original}] of sources) {
        mesh.geometry.dispose();
        mesh.geometry = original;
      }
      for (const line of strokes) { scene.remove(line); line.geometry.dispose(); }
      for (const material of new Set(fixtures.map(fixture => fixture.material))) material.dispose();
      for (const fixture of fixtures) {
        scene.remove(fixture);
        fixture.geometry.dispose();
      }
      if (!rim) rimMaterial.dispose();
      chalk.dispose();
      ballMaterial.dispose();
      world.free();
    }
  };
}
