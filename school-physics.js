import RAPIER from '@dimforge/rapier3d-compat';
import {Box3, BoxGeometry, BufferGeometry, Float32BufferAttribute, Line, LineBasicMaterial, Matrix4, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry, Triangle, Vector3} from 'three';
import {computeBoundsTree} from 'three-mesh-bvh';
import {splitParts} from './doors.js';

const timestep = 1 / 60;
const down = new Vector3(0, -1, 0);
let ready;

function trianglesInZone(mesh, matrix, zone) {
  const {geometry} = mesh;
  const position = geometry.attributes.position;
  const index = geometry.index;
  const triangle = new Triangle();
  const vertices = [], indices = [], remap = new Map();
  for (let i = 0; i + 2 < (index?.count ?? position.count); i += 3) {
    const a = index ? index.getX(i) : i;
    const b = index ? index.getX(i + 1) : i + 1;
    const c = index ? index.getX(i + 2) : i + 2;
    triangle.a.fromBufferAttribute(position, a).applyMatrix4(matrix);
    triangle.b.fromBufferAttribute(position, b).applyMatrix4(matrix);
    triangle.c.fromBufferAttribute(position, c).applyMatrix4(matrix);
    if (!zone.intersectsTriangle(triangle)) continue;
    for (const [id, point] of [[a, triangle.a], [b, triangle.b], [c, triangle.c]]) {
      if (!remap.has(id)) {
        remap.set(id, vertices.length / 3);
        vertices.push(point.x, point.y, point.z);
      }
      indices.push(remap.get(id));
    }
  }
  return indices.length && RAPIER.ColliderDesc.trimesh(new Float32Array(vertices), new Uint32Array(indices), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES);
}

export function preparePhysics() {
  return ready ??= RAPIER.init().catch(error => { ready = null; throw error; });
}

export function createSchoolPhysics({scene, meshes, doors, camera, hit, onBasket}) {
  const world = new RAPIER.World({x: 0, y: -9.81, z: 0});
  world.timestep = timestep;
  const zone = new Box3().setFromCenterAndSize(camera.position, new Vector3(30, 12, 30));
  const props = new Map(), sources = new Map(), doorBodies = [];
  const look = new Vector3(), target = new Vector3(), force = new Vector3(), velocity = new Vector3();
  const bounds = new Box3(), transform = new Matrix4();
  let held, carryDistance, chargeAt, blockedTime = 0, accumulator = 0;
  let dirty = false;
  const fixtures = [];
  const strokes = [];
  const chalk = new LineBasicMaterial({color: 0xf1deac});
  let stroke;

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

  function addProp(mesh, centre, shape, mass, restitution) {
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(centre.x, centre.y, centre.z).setCcdEnabled(true)
      .setLinearDamping(.18).setAngularDamping(.32));
    world.createCollider(shape.setMass(mass).setFriction(.68).setRestitution(restitution), body);
    const prop = {body, mesh, mass};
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
    addProp(visual, centre, shape, chair ? 4.5 : size.x * size.z > .9 ? 24 : 14, .12);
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

  for (const mesh of meshes) {
    if (props.has(mesh)) continue;
    const geometry = mesh.geometry;
    geometry.computeBoundingBox();
    const hinge = doors.get(mesh);
    if (hinge) {
      const inverse = transform.copy(hinge.matrixWorld).invert().multiply(mesh.matrixWorld);
      const position = hinge.getWorldPosition(new Vector3());
      if (!zone.containsPoint(position)) continue;
      const descriptor = trianglesInZone(mesh, inverse, new Box3(new Vector3(-1e4, -1e4, -1e4), new Vector3(1e4, 1e4, 1e4)));
      if (!descriptor) continue;
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(...position));
      world.createCollider(descriptor, body);
      doorBodies.push({hinge, body});
      continue;
    }
    const instance = new Matrix4();
    for (let i = 0; i < (mesh.isInstancedMesh ? mesh.count : 1); i++) {
      if (mesh.isInstancedMesh) {
        mesh.getMatrixAt(i, instance);
        transform.multiplyMatrices(mesh.matrixWorld, instance);
      } else transform.copy(mesh.matrixWorld);
      if (!bounds.copy(geometry.boundingBox).applyMatrix4(transform).intersectsBox(zone)) continue;
      const collider = trianglesInZone(mesh, transform, zone);
      if (collider) world.createCollider(collider.setFriction(.77));
    }
  }

  const forward = camera.getWorldDirection(look).setY(0).normalize();
  const floor = hit(target.copy(camera.position).add(forward), down, 2.5);
  const ballMaterial = new MeshStandardMaterial({color: 0xb55324, roughness: .82});
  const rimMaterial = new MeshStandardMaterial({color: 0x9e3628, roughness: .46});
  const ball = floor && addProp(new Mesh(new SphereGeometry(.12, 20, 12), ballMaterial),
    floor.point.clone().add(new Vector3(0, .15, 0)), RAPIER.ColliderDesc.ball(.12), .62, .72);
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
  const quaternion = camera.quaternion.clone();

  function release() {
    held = null;
    chargeAt = null;
    blockedTime = 0;
  }

  return {
    cancelCharge() { chargeAt = null; },
    stopDrawing() { stroke = null; },
    draw,
    grab(gravity) {
      if (held) { release(); return true; }
      camera.getWorldDirection(look);
      const contact = hit(camera.position, look, gravity ? 4 : 1.9);
      const prop = props.get(contact?.object);
      if (!prop) return false;
      if (prop.mass > 20) {
        prop.body.applyImpulse(look.multiplyScalar(9).setY(.15), true);
        return true;
      }
      carryDistance = prop.mass <= 5 ? 1.15 : 1.48;
      held = prop;
      return true;
    },
    charge(time) {
      if (!held || held.mass > 5 || chargeAt != null) return false;
      chargeAt = time;
      return true;
    },
    throw(time) {
      if (!held || chargeAt == null) return;
      camera.getWorldDirection(look);
      const speed = 2 + Math.min(1, (time - chargeAt) / 800) * 5;
      held.body.applyImpulse(look.multiplyScalar(speed * held.mass), true);
      release();
    },
    update(dt, eye) {
      accumulator = Math.min(accumulator + dt, .08);
      dirty = false;
      for (const {hinge, body} of doorBodies) {
        body.setNextKinematicTranslation(hinge.getWorldPosition(target));
        body.setNextKinematicRotation(hinge.getWorldQuaternion(quaternion));
      }
      target.copy(camera.position).y -= eye * .46;
      player.setNextKinematicTranslation(target);
      while (accumulator >= timestep) {
        if (held) {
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
        world.step();
        if (ball && rim) {
          const position = ball.body.translation();
          if (held !== ball && previousBallY > rim.y && position.y <= rim.y &&
              Math.hypot(position.x - rim.x, position.z - rim.z) < .103) onBasket?.(++baskets);
          previousBallY = position.y;
        }
        accumulator -= timestep;
      }
      for (const {body, mesh} of props.values()) {
        const position = body.translation();
        const rotation = body.rotation();
        if (mesh.position.equals(position) && mesh.quaternion.dot(rotation) > .99999999) continue;
        mesh.position.copy(position);
        mesh.quaternion.copy(rotation);
        mesh.updateMatrixWorld(true);
        dirty = true;
      }
      return dirty;
    },
    dispose() {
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
