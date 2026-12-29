import {planeFlightEnd} from './paper-plane-flight.js';
import RAPIER from '@dimforge/rapier3d-compat';
import {courtArc, courtChargeTime, shotVelocity} from './court-shot.js';
import {Points, PointsMaterial, Box3, BoxGeometry, BufferGeometry, CapsuleGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Frustum, Group, Line, LineBasicMaterial, Matrix3, Matrix4, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, SpotLight, TorusGeometry, Triangle, Vector3} from 'three';
import {computeBoundsTree, CONTAINED} from 'three-mesh-bvh';
import {hardwareMaterials, propProfiles, scanSchoolProps} from './school-props.js';
import {createLoungeContact, loungeContactCandidates} from './lounge-contact.js';
// How many thrown things keep a shadow; the newest win.
const looseLimit = 12;

// Loose things stand in the same light as the school around them.
function lit(look) {
  const material = new MeshStandardMaterial(look);
  lightSchoolMaterial(material);
  return material;
}

export {stablePropId, propProfiles, hardwareMaterials} from './school-props.js';
import {deliveryTeam} from './chaos-delivery.js';
import {createItemMesh, schoolItems} from './school-items.js';
import {lightSchoolMaterial} from './school-field.js';
import {createLooseShadows} from './contact-shadow.js';
import {stitchBall} from './basketball.js';
import {createWallTennis, tennisContact} from './wall-tennis.js';
import {tennisHasSupport} from './tennis-support.js';
import {createChalkStorage, indexChalkBoards, isChalkBoard, maxChalkPoints, maxChalkStrokes} from './chalk-drawings.js';
import {bottleFlipLaunch, bottleUpright, createBottleFlip} from './bottle-flip.js';
import {nearestChalkStroke} from './chalk-eraser.js';
import {createBinPrecisionShot} from './bin-precision.js';
import {crossedBasket} from './basket-scoring.js';
import {createGripLink, furnitureSurfaceFriction, gripImpulse, gripReach, moveGripGoal, requestTurn, stepTurn} from './grip-link.js';
import {createGripSurfaceProbe} from './grip-surface.js';
import {createRagdollClearance} from './ragdoll-clearance.js';
import {createRagdollContact} from './ragdoll-contact.js';

const timestep = 1 / 60;
const down = new Vector3(0, -1, 0);

// Budgets: thrown items per room, furniture turned into visible rigid props at once, and the
// distances (metres) for streaming 24 m cells and for switching furniture between frozen and live.
const maxItems = 24, maxConverted = 160, cellSize = 24;
const ranges = {load: 13, unload: 24, park: 22};
// The packed map has seat-only components, joined groups of neighbouring chairs and
// detached armrests. Bounding envelopes reject these when Blender ownership is absent.
const furnitureBudget = 4;
const streamBudgetMs = 2;
// Furniture as the map left it is often tucked in (a chair under a desk), so its collision
// shapes overlap. Pieces nobody has touched ignore each other; once one is grabbed, pushed or hit
// it joins the live group and collides with everything. Bits: 1 world, 2 resting, 4 live.
const groups = {rest: 0x00020005, live: 0x0004ffff};
let ready;

function trianglesInZone(geometry, matrix, zone, alreadyLoaded) {
  const position = geometry.attributes.position;
  const index = geometry.index;
  const triangle = new Triangle();
  const vertices = [], indices = [], remap = new Map();
  function appendVertex(id, point) {
    let mapped = remap.get(id);
    if (mapped === undefined) {
      mapped = vertices.length / 3;
      if (!point) point = triangle.a.fromBufferAttribute(position, id).applyMatrix4(matrix);
      remap.set(id, mapped);
      vertices.push(point.x, point.y, point.z);
    }
    indices.push(mapped);
  }

  function corner(id, out) {
    const mapped = remap.get(id);
    return mapped === undefined
      ? out.fromBufferAttribute(position, id).applyMatrix4(matrix)
      : out.fromArray(vertices, mapped * 3);
  }

  function append(i, contained = false) {
    const a = index ? index.getX(i) : i;
    const b = index ? index.getX(i + 1) : i + 1;
    const c = index ? index.getX(i + 2) : i + 2;
    if (contained && !alreadyLoaded) {
      // A world-space node box fully inside the cell also contains every triangle
      // below it. Copy unique vertices, but skip per-triangle clipping and transforms.
      appendVertex(a);
      appendVertex(b);
      appendVertex(c);
      return;
    }
    corner(a, triangle.a);
    corner(b, triangle.b);
    corner(c, triangle.c);
    if ((!contained && !zone.intersectsTriangle(triangle)) || alreadyLoaded?.intersectsTriangle(triangle)) return;
    appendVertex(a, triangle.a);
    appendVertex(b, triangle.b);
    appendVertex(c, triangle.c);
  }

  if (geometry.boundsTree) {
    const nodeBounds = new Box3();
    geometry.boundsTree.shapecast({
      intersectsBounds(box) {
        nodeBounds.copy(box).applyMatrix4(matrix);
        if (zone.containsBox(nodeBounds)) return CONTAINED;
        return zone.intersectsBox(nodeBounds);
      },
      intersectsTriangle: (_triangle, index, contained) => { append(index * 3, contained); return false; },
    });
  } else {
    for (let i = 0; i + 2 < (index?.count ?? position.count); i += 3) append(i);
  }
  return indices.length && RAPIER.ColliderDesc.trimesh(new Float32Array(vertices), new Uint32Array(indices), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES);
}

// Also the pieces that belong to the building because they touch each other.
const furnishing = ({material}) => material && (hardwareMaterials.test(material.name) || propProfiles.some(({test}) => test.test(material.name)));

const aimAround = [[0, -.045], [0, .045], [-.045, 0], [.045, 0], [0, -.09], [0, .09]];

export function preparePhysics() {
  return ready ??= RAPIER.init().catch(error => { ready = null; throw error; });
}

export function createSchoolPhysics({scene, meshes, doors, camera, hit, activities = true, mapVersion, getChalkStorage = () => globalThis.localStorage, cleanupAfter = 120000, clock = () => performance.now(), onBasket, onBin, onBinPrecision, onImpact, onRagdollContact, onHit, onThrow, onPlane, onTennis, onTennisVolley, bottleBest, onBottleFlip}) {
  const world = new RAPIER.World({x: 0, y: -9.81, z: 0});
  world.timestep = timestep;
  const props = new Map(), sources = new Map(), propOf = new Map();
  // Networked pieces use stable IDs. Remote transforms are kept until the streamed cell that
  // owns a piece has been converted locally, so nothing is lost while it is out of range.
  const propById = new Map(), entryById = new Map(), remoteStates = new Map();
  const networkEvents = [];
  const look = new Vector3(), target = new Vector3(), force = new Vector3(), velocity = new Vector3();
  const bounds = new Box3(), transform = new Matrix4();
  const doorSize = new Vector3(), doorScale = new Vector3();
  const quaternion = new Quaternion();
  const right = new Vector3();
  const pocket = [], hand = new Group(), grip = new Vector3(), fromHand = new Vector3();
  const sleeve = new Mesh(new BoxGeometry(.084, .086, .31), lit({color: 0x343840}));
  sleeve.position.set(.028, -.048, .16);
  sleeve.rotation.y = -.14;
  const palm = new Mesh(new SphereGeometry(.046, 10, 6), lit({color: 0xab7960}));
  palm.scale.set(.75, .56, 1.18);
  palm.position.set(0, -.031, .028);
  hand.add(sleeve, palm);
  hand.visible = false;
  camera.add(hand);
  let held, pushing, coasting, carryDistance, chargeAt, toss, blockedTime = 0, accumulator = 0;
  let flashlight;
  const beamDirection = new Vector3();
  let impactAt = 0, hitAt = 0;
  let dirty = false;
  const fixtures = [];
  const tennis = activities ? createWallTennis(onTennis, onTennisVolley) : null;
  const bottleFlip = activities ? createBottleFlip(bottleBest) : null;
  const schoolStatics = tennis ? new Set() : null;
  let tennisBall;
  const toBall = new Vector3();
  function catchReturn() {
    if (held || pushing || ragdoll || !tennis.readyToCatch()) return;
    // Test the moving centre at physics frequency, before the next frame.
    // A hand can reach below the eye but cannot reach through a wall.
    toBall.copy(tennisBall.body.translation()).sub(camera.position);
    const distance = toBall.length();
    if (distance > 1.45 || distance < .05 || toBall.y < -1.19 || toBall.y > .42) return;
    toBall.divideScalar(distance);
    if (camera.getWorldDirection(look).dot(toBall) < .52) return;
    const obstacle = hit(camera.position, toBall, distance - .035);
    if (obstacle && obstacle.object !== tennisBall.mesh) return;
    tennis.retrieve();
    placeInHand(tennisBall);
    dirty = true;
  }
  const beforeTennis = new Vector3();
  let converted = 0, streamClock = 0, pieceStats = null;
  const strokes = [];
  const chalk = new LineBasicMaterial({color: 0xf1deac});
  let stroke, chalkDirty = false, lastEraseAt = -Infinity;
  const chalkBoards = activities && mapVersion ? indexChalkBoards(meshes) : null;
  const chalkStorage = chalkBoards && createChalkStorage(mapVersion, chalkBoards.boards, getChalkStorage);

  function addStroke(board, points = []) {
    const line = new Line(new BufferGeometry().setFromPoints(points), chalk);
    const next = {board, line, points};
    strokes.push(next);
    scene.add(line);
    if (strokes.length > maxChalkStrokes) {
      const old = strokes.shift().line;
      scene.remove(old);
      old.geometry.dispose();
    }
    return next;
  }
  for (const saved of chalkStorage?.load() ?? []) {
    addStroke(saved.board, saved.points.map(point => new Vector3().fromArray(point)));
  }

  function stopDrawing() {
    stroke = null;
    if (!chalkDirty) return;
    chalkDirty = false;
    chalkStorage?.save(strokes, chalkBoards.signatureOf);
  }

  function eraserContact() {
    if (!activities || held?.name !== 'chalk') return null;
    const contact = hit(camera.position, camera.getWorldDirection(look), 1.9);
    return isChalkBoard(contact?.object) ? contact : null;
  }

  function erase() {
    const contact = eraserContact();
    if (!contact) return false;
    const time = clock();
    if (time - lastEraseAt < 80) return false;
    lastEraseAt = time;
    const index = nearestChalkStroke(strokes, contact.object, contact.point);
    if (index < 0) return false;
    const [removed] = strokes.splice(index, 1);
    if (stroke === removed) stroke = null;
    scene.remove(removed.line);
    removed.line.geometry.dispose();
    chalkDirty ||= Boolean(chalkStorage);
    return true;
  }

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
    if (!isChalkBoard(contact?.object)) {
      stopDrawing();
      return false;
    }
    const point = contact.point.clone().addScaledVector(look, -.007);
    if (stroke?.points.at(-1).distanceToSquared(point) < .0004) return false;
    if (!stroke || stroke.board !== contact.object || stroke.points.length >= maxChalkPoints ||
        stroke.points.at(-1).distanceToSquared(point) > .09) {
      stroke = addStroke(contact.object);
    }
    stroke.points.push(point);
    chalkDirty ||= Boolean(chalkStorage);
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
      body, collider, colliders: [collider], mesh, mass, name, item, home: centre.clone(),
      calm: 0, speed: 0,
    };
    props.set(mesh, prop);
    propOf.set(mesh, prop);
    mesh.position.copy(centre);
    scene.add(mesh);
    mesh.updateMatrixWorld(true);
    meshes.push(mesh);
    return prop;
  }

  // ---- Streaming. Static collision and furniture bodies exist only for 24 m cells near the
  // player (or near an item in flight). Furniture parts become visible rigid props only when the
  // player is close; far from the player they stay frozen where they were left, and cells that
  // unload remember the pose of every moved prop.
  const worldFloor = (() => {
    const all = new Box3();
    for (const mesh of meshes) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      all.union(bounds.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld));
    }
    return all.isEmpty() ? -50 : all.min.y;
  })();
  const entries = [], byCell = new Map(), collisionOf = new Map(), hiddenInstances = new Map();
  const loaded = new Map(), dirtySources = new Set(), cellGeometry = new Map();
  const entryFromCollider = new Map(), floorFriction = new Map();
  const pendingColliders = new Set();
  let streamOrder = [], cellPreparation;
  const refreshCells = new Set();
  const cellKey = (x, z) => Math.floor(x / cellSize) + ',' + Math.floor(z / cellSize);
  const cellDistance = (key, x, z) => {
    const [ix, iz] = key.split(',').map(Number);
    const dx = Math.max(ix * cellSize - x, 0, x - (ix + 1) * cellSize);
    const dz = Math.max(iz * cellSize - z, 0, z - (iz + 1) * cellSize);
    return Math.hypot(dx, dz);
  };

  function entriesInCell(key) {
    if (!byCell.has(key)) byCell.set(key, []);
    return byCell.get(key);
  }

  function setEntryCell(entry, key) {
    if (key === entry.cell) return;
    const old = entriesInCell(entry.cell), index = old.indexOf(entry);
    if (index >= 0) old.splice(index, 1);
    entriesInCell(key).push(entry);
    entry.cell = key;
  }

  // Parts of every furniture and hardware mesh, grouped into whole pieces. Instanced meshes are
  // one part per instance and never need grouping.
  const catalogue = scanSchoolProps(meshes);
  const {owned, entryFromSource} = catalogue;
  pieceStats = catalogue.pieceStats;
  for (const [mesh, instances] of catalogue.hiddenInstances) hiddenInstances.set(mesh, instances);
  for (const entry of catalogue.entries) {
    entries.push(entry);
    entryById.set(entry.id, entry);
    entry.cell = cellKey(entry.centre.x, entry.centre.z);
    entriesInCell(entry.cell).push(entry);
  }
  const loungeContact = activities ? createLoungeContact(scene, loungeContactCandidates(entries, mapVersion), (x, bottom, z) => {
    const origin = {x, y: bottom + .045, z};
    const ray = new RAPIER.Ray(origin, down);
    const support = world.castRayAndGetNormal(ray, .19, false, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined, undefined, undefined, collider => schoolStatics.has(collider.handle));
    return support && support.normal.y > .96 ? origin.y - support.timeOfImpact : null;
  }) : null;
  // Static collision never contains the triangles of a piece: the piece has its own body.
  for (const [mesh, ids] of owned) {
    const source = mesh.geometry.index, kept = [];
    for (let i = 0; i < source.count; i += 3) {
      if (!ids.has(source.getX(i))) kept.push(source.getX(i), source.getX(i + 1), source.getX(i + 2));
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', mesh.geometry.attributes.position);
    geometry.setIndex(kept);
    if (kept.length) computeBoundsTree.call(geometry);
    collisionOf.set(mesh, geometry);
  }

  function* geometryInCell(region) {
    const statics = [], leaves = [];
    const instance = new Matrix4();
    const fullLeaf = new Box3(new Vector3(-1e4, -1e4, -1e4), new Vector3(1e4, 1e4, 1e4));
    for (const mesh of meshes) {
      yield;
      if (propOf.has(mesh)) continue;
      const {geometry} = mesh;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const hinge = doors.get(mesh);
      if (hinge) {
        const position = hinge.getWorldPosition(new Vector3());
        if (!region.containsPoint(position)) continue;
        const inverse = transform.copy(hinge.matrixWorld).invert().multiply(mesh.matrixWorld);
        const descriptor = trianglesInZone(geometry, inverse, fullLeaf);
        if (!descriptor) continue;
        leaves.push({hinge, descriptor});
        continue;
      }
      const hidden = hiddenInstances.get(mesh);
      for (let i = 0; i < (mesh.isInstancedMesh ? mesh.count : 1); i++) {
        if (i > 0 && i % 32 === 0) yield;
        if (hidden?.has(i)) continue;
        if (mesh.isInstancedMesh) {
          mesh.getMatrixAt(i, instance);
          transform.multiplyMatrices(mesh.matrixWorld, instance);
        } else transform.copy(mesh.matrixWorld);
        if (!bounds.copy(geometry.boundingBox).applyMatrix4(transform).intersectsBox(region)) continue;
        const collider = trianglesInZone(collisionOf.get(mesh) ?? geometry, transform, region);
        if (collider) statics.push({descriptor: collider.setFriction(.77),
          friction: furnitureSurfaceFriction(mesh.material?.name ?? '')});
      }
    }
    return {statics, leaves};
  }

  function attachColliders(entry, interactive = false) {
    if (entry.dead || entry.body || (entry.colliders && !interactive)) return;
    if (entry.colliders) detachColliders(entry);
    // Cache the convex shapes, including their per-part mass, across cell unloads.
    entry.shapes ??= entry.parts.map(part => {
      const points = new Float32Array(part.local.length * 3);
      part.local.forEach((point, i) => {
        target.copy(point).applyMatrix4(part.matrix).sub(entry.centre).toArray(points, i * 3);
      });
      const shape = RAPIER.ColliderDesc.convexHull(points);
      return shape?.setMass(Math.max(.01, entry.mass * part.share))
        .setFriction(.68).setRestitution(entry.restitution);
    }).filter(Boolean);
    if (!entry.shapes.length) { entry.dead = true; return; }
    const at = entry.prop?.mesh;
    if (interactive || at) {
      const position = at?.position ?? entry.centre;
      const descriptor = RAPIER.RigidBodyDesc.fixed().setTranslation(...position);
      if (at) descriptor.setRotation(at.quaternion);
      entry.body = world.createRigidBody(descriptor);
    }
    // Untouched components are positioned in world space and have no simulated body.
    // Moving a piece replaces that set with one compound body and the same shapes.
    const offset = entry.body ? null : entry.centre;
    entry.colliders = entry.shapes.map(shape => {
      const collider = world.createCollider(shape
        .setTranslation(offset?.x ?? 0, offset?.y ?? 0, offset?.z ?? 0)
        .setCollisionGroups(entry.prop?.live ? groups.live : groups.rest), entry.body);
      entryFromCollider.set(collider.handle, entry);
      return collider;
    });
    pendingColliders.delete(entry);
    entry.collider = entry.colliders[0];
    if (entry.prop) {
      entry.prop.body = entry.body;
      entry.prop.collider = entry.collider;
      entry.prop.colliders = entry.colliders;
      entry.prop.parked = true;
    }
  }

  function detachColliders(entry) {
    if (!entry.colliders) return;
    for (const collider of entry.colliders) entryFromCollider.delete(collider.handle);
    if (entry.body) world.removeRigidBody(entry.body);
    else for (const collider of entry.colliders) world.removeCollider(collider, false);
    entry.body = entry.collider = entry.colliders = null;
    if (entry.prop) {
      entry.prop.body = entry.prop.collider = entry.prop.colliders = null;
      // Equal snapshots still need applying when a new rigid body replaces this one.
      delete entry.prop.remotePose;
    }
  }

  function cellRegion(key) {
    const [ix, iz] = key.split(',').map(Number);
    return new Box3(new Vector3(ix * cellSize, -1e3, iz * cellSize), new Vector3((ix + 1) * cellSize, 1e3, (iz + 1) * cellSize));
  }

  function* prepareCell(key, cell) {
    let cached = cellGeometry.get(key);
    if (!cached) {
      cached = yield* geometryInCell(cellRegion(key));
      if (cached.statics.length || cached.leaves.length) cellGeometry.set(key, cached);
    }
    for (const {descriptor, friction} of cached.statics) {
      const collider = world.createCollider(descriptor);
      if (friction !== .77) floorFriction.set(collider.handle, friction);
      cell.statics.push(collider);
      schoolStatics?.add(collider.handle);
      yield;
    }
    for (const {hinge, descriptor} of cached.leaves) {
      const collider = world.createCollider(descriptor
        .setTranslation(...hinge.getWorldPosition(target)).setRotation(hinge.getWorldQuaternion(quaternion)));
      cell.doors.push({hinge, angle: hinge.rotation.y, collider});
      yield;
    }
  }

  function startCell(key) {
    const cell = {statics: [], doors: [], entries: entriesInCell(key)};
    return {key, cell, job: prepareCell(key, cell)};
  }

  function completeCell({key, cell}) {
    const point = camera.position;
    for (const entry of [...cell.entries].sort((a, b) => a.centre.distanceToSquared(point) - b.centre.distanceToSquared(point))) {
      if (!entry.colliders && !entry.dead) pendingColliders.add(entry);
    }
    const previous = loaded.get(key);
    if (previous) removeCellGeometry(previous);
    loaded.set(key, cell);
    refreshCells.delete(key);
  }

  function loadCell(key) {
    const task = cellPreparation?.key === key ? cellPreparation : startCell(key);
    while (!task.job.next().done) {
      // Interactions need the entire cell for their first simulation step.
    }
    if (cellPreparation === task) cellPreparation = null;
    completeCell(task);
  }

  function updateDoors({doors}) {
    for (const door of doors) {
      const {hinge, collider} = door;
      if (door.angle === hinge.rotation.y) continue;
      door.angle = hinge.rotation.y;
      collider.setTranslation(hinge.getWorldPosition(target));
      collider.setRotation(hinge.getWorldQuaternion(quaternion));
    }
  }

  function removeCellGeometry({statics, doors}) {
    for (const collider of statics) {
      schoolStatics?.delete(collider.handle);
      floorFriction.delete(collider.handle);
      world.removeCollider(collider, false);
    }
    for (const {collider} of doors) world.removeCollider(collider, false);
  }

  function unloadCell(key) {
    const cell = loaded.get(key);
    removeCellGeometry(cell);
    for (const entry of cell.entries) {
      pendingColliders.delete(entry);
      if (entry.prop && (entry.prop === held || entry.prop === pushing?.prop)) continue;
      // A piece nobody touched goes back into the map; a moved one keeps its pose.
      if (entry.prop && !entry.prop.moved) revert(entry);
      detachColliders(entry);
    }
    loaded.delete(key);
    refreshCells.delete(key);
  }

  function rebuildSource(mesh) {
    const source = sources.get(mesh);
    const index = source.original.index, kept = [];
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i);
      if (!source.hidden.has(a)) kept.push(a, index.getX(i + 1), index.getX(i + 2));
    }
    const geometry = new BufferGeometry();
    for (const [name, attribute] of Object.entries(source.original.attributes)) geometry.setAttribute(name, attribute);
    geometry.setIndex(kept);
    geometry.boundsTree = kept.length ? computeBoundsTree.call(geometry) : null;
    if (mesh.geometry !== source.original) mesh.geometry.dispose();
    mesh.geometry = geometry;
  }

  function hide(entry, on) {
    for (const part of entry.parts) {
      const {mesh} = part;
      if (part.instance >= 0) {
        if (on) {
          mesh.getMatrixAt(part.instance, transform);
          part.instanceMatrix = transform.clone();
          mesh.setMatrixAt(part.instance, new Matrix4().makeScale(0, 0, 0));
        } else mesh.setMatrixAt(part.instance, part.instanceMatrix);
        mesh.instanceMatrix.needsUpdate = true;
        continue;
      }
      if (!sources.has(mesh)) sources.set(mesh, {original: mesh.geometry, hidden: new Set()});
      const source = sources.get(mesh);
      for (const id of part.vertices) on ? source.hidden.add(id) : source.hidden.delete(id);
      dirtySources.add(mesh);
    }
  }

  // The visible copy of one part of a piece, positioned about the piece's centre.
  function partMesh(part, centre) {
    const {mesh} = part;
    let geometry;
    if (part.instance >= 0) {
      geometry = mesh.geometry.clone().applyMatrix4(part.matrix);
    } else {
      geometry = new BufferGeometry();
      const indices = [...part.vertices];
      const remap = new Map(indices.map((id, local) => [id, local]));
      for (const [name, attribute] of Object.entries(mesh.geometry.attributes)) {
        const values = [];
        for (const id of indices) {
          for (let component = 0; component < attribute.itemSize; component++) values.push(attribute.getComponent(id, component));
        }
        geometry.setAttribute(name, new Float32BufferAttribute(values, attribute.itemSize));
      }
      geometry.setIndex(part.triangles.map(id => remap.get(id)));
      geometry.applyMatrix4(mesh.matrixWorld);
    }
    geometry.translate(-centre.x, -centre.y, -centre.z);
    return new Mesh(geometry, mesh.material);
  }

  function convert(entry) {
    const {centre} = entry;
    const children = entry.parts.map(part => partMesh(part, centre));
    // A piece with one part is a plain mesh; a piece with legs and a frame is a group of meshes.
    let visual = children[0];
    if (children.length > 1) {
      visual = new Group();
      visual.add(...children);
    }
    visual.position.copy(centre);
    scene.add(visual);
    visual.updateMatrixWorld(true);
    meshes.push(...children);
    hide(entry, true);
    const {body, collider, colliders} = entry;
    // Furniture is thick and slow: no continuous collision detection, unlike thrown items.
    body.setLinearDamping(.18);
    body.setAngularDamping(.38);
    body.setGravityScale(1, false);
    const prop = {body, collider, colliders, mesh: visual, parts: children, mass: entry.mass, name: entry.name, item: null, home: entry.home, calm: 0, speed: 0, entry, parked: true, moved: false};
    props.set(visual, prop);
    for (const child of children) propOf.set(child, prop);
    entry.prop = prop;
    prop.id = entry.id;
    propById.set(entry.id, prop);
    const pending = remoteStates.get(entry.id);
    if (pending) {
      if (pending.state === 'idle') applyRemote(pending);
      else followRemote(prop, pending);
    }
    converted++;
    dirty = true;
  }

  function disposeVisual(prop) {
    for (const child of prop.parts ?? [prop.mesh]) {
      propOf.delete(child);
      const at = meshes.indexOf(child);
      if (at !== -1) meshes.splice(at, 1);
      child.geometry.dispose();
    }
    props.delete(prop.mesh);
    scene.remove(prop.mesh);
  }

  function revert(entry) {
    const {prop} = entry;
    if (propById.get(prop.id) === prop) propById.delete(prop.id);
    disposeVisual(prop);
    hide(entry, false);
    entry.prop = null;
    converted--;
    dirty = true;
  }

  function liven(prop) {
    if (prop.live || prop.item || !prop.collider) return;
    prop.live = true;
    for (const collider of prop.colliders) collider.setCollisionGroups(groups.live);
  }

  function park(prop) {
    if (prop.parked || !prop.body) return;
    prop.body.setBodyType(RAPIER.RigidBodyType.Fixed, true);
    prop.parked = true;
  }

  function wake(prop) {
    if (!prop.parked || !prop.body) return;
    prop.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    prop.body.recomputeMassPropertiesFromColliders();
    prop.parked = false;
    prop.calm = 0;
  }

  function flushSources() {
    for (const mesh of dirtySources) rebuildSource(mesh);
    dirtySources.clear();
  }

  function activate(entry) {
    if (entry.dead) return null;
    if (entry.prop?.body && !entry.prop.parked) return entry.prop;
    if (!entry.prop && converted >= maxConverted) return null;
    if (!loaded.has(entry.cell)) loadCell(entry.cell);
    attachColliders(entry, true);
    if (!entry.body) return null;
    if (!entry.prop) convert(entry);
    // A streamed remote-held piece is parked but still owned. Local contact
    // may inspect its body (for a helper grip), not return it to simulation.
    if (!entry.prop.remoteOwner) {
      wake(entry.prop);
      liven(entry.prop);
    }
    return entry.prop;
  }

  // The bare crosshair slips through the gap between a seat and its back. Look a
  // finger's width around it, for light things nearer than what it does meet.
  function aimedAt(distance) {
    const forward = camera.getWorldDirection(look).clone(), contact = hit(camera.position, forward, distance);
    const straight = pieceAt(contact);
    if (straight || doors.has(contact?.object)) return straight;
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1), side = new Vector3();
    for (const [x, y] of aimAround) {
      side.copy(forward).addScaledVector(right, x).addScaledVector(up, y).normalize();
      const near = hit(camera.position, side, contact ? Math.min(distance, contact.distance) : distance);
      const piece = near && !doors.has(near.object) && pieceAt(near);
      if (piece && (piece.prop ?? piece.entry).mass <= 20) return piece;
    }
    return null;
  }
  function pieceAt(contact) {
    const prop = propOf.get(contact?.object);
    if (prop) return {prop, point: contact.point, contact};
    const index = contact?.instanceId ?? contact?.face?.a;
    const entry = entryFromSource.get(contact?.object)?.get(index);
    return entry && !entry.dead && !entry.prop ? {entry, point: contact.point, contact} : null;
  }

  // Updating the wanted set is cheap. Preparing one cell and a few fixed colliders is a
  // separate per-frame job; a stationary school never creates dynamic furniture.
  function planStream() {
    const point = camera.position;
    const wanted = new Set();
    const consider = (x, z, reach) => {
      const ix = Math.floor(x / cellSize), iz = Math.floor(z / cellSize), span = Math.ceil(reach / cellSize);
      for (let dx = -span; dx <= span; dx++) for (let dz = -span; dz <= span; dz++) {
        const key = (ix + dx) + ',' + (iz + dz);
        if (cellDistance(key, x, z) <= reach) wanted.add(key);
      }
    };
    consider(point.x, point.z, ranges.load);
    for (const prop of props.values()) {
      if (!prop.body || prop === held || prop.parked || prop.body.isSleeping()) continue;
      const at = prop.body.translation();
      consider(at.x, at.z, 6);
    }
    if (cellPreparation && !wanted.has(cellPreparation.key)) {
      removeCellGeometry(cellPreparation.cell);
      cellPreparation = null;
    }
    streamOrder = [...wanted].filter(key => !loaded.has(key))
      .sort((a, b) => cellDistance(a, point.x, point.z) - cellDistance(b, point.x, point.z));
    for (const [key] of loaded) {
      if (wanted.has(key) || cellDistance(key, point.x, point.z) < ranges.unload) continue;
      const keep = [...props.values()].some(prop => prop.item && prop.body &&
        cellKey(prop.body.translation().x, prop.body.translation().z) === key);
      if (!keep) unloadCell(key);
    }
    for (const prop of props.values()) {
      if (!prop.entry || !prop.body || prop === held || prop === pushing?.prop) continue;
      const at = prop.mesh.position;
      if (Math.hypot(at.x - point.x, at.z - point.z) > ranges.park) park(prop);
    }
  }

  function streamFrame() {
    const deadline = performance.now() + streamBudgetMs;
    if (!cellPreparation) {
      const refresh = refreshCells.values().next().value;
      const key = refresh ?? streamOrder.shift();
      if (key !== undefined && (refresh !== undefined || !loaded.has(key))) cellPreparation = startCell(key);
    }
    // Give fixed bodies a turn even while a dense cell is still being prepared.
    let count = 0;
    for (const entry of pendingColliders) {
      if (count >= furnitureBudget || performance.now() >= deadline) break;
      pendingColliders.delete(entry);
      const pending = remoteStates.get(entry.id);
      if (pending) applyRemote(pending);
      if (!entry.colliders) attachColliders(entry);
      count++;
    }
    while (cellPreparation && performance.now() < deadline) {
      if (cellPreparation.job.next().done) {
        completeCell(cellPreparation);
        cellPreparation = null;
      }
    }
  }

  function prepareThrowArea() {
    const key = cellKey(camera.position.x, camera.position.z);
    if (!loaded.has(key)) loadCell(key);
    planStream();
  }

  const forward = camera.getWorldDirection(look).setY(0).normalize();
  const floor = activities && hit(target.copy(camera.position).add(forward), down, 2.5);
  const ballMaterial = stitchBall(new MeshStandardMaterial({color: 0xc26a34, roughness: .82}));
  lightSchoolMaterial(ballMaterial);
  const rimMaterial = lit({color: 0x9e3628, roughness: .46});
  const ball = floor && addProp(new Mesh(new SphereGeometry(.12, 28, 18), ballMaterial),
    floor.point.clone().add(new Vector3(0, .12, 0)), RAPIER.ColliderDesc.ball(.12), .62, .72, 'ball');
  if (ball) ball.body.sleep();
  // A dark spot on the floor under the ball and everything thrown.
  const looseShadows = createLooseShadows(scene, 1 + looseLimit);
  const looseRay = new RAPIER.Ray({x: 0, y: 0, z: 0}, down);
  let grounded = !ball;      // the floor under a sleeping ball may still be loading
  function groundLoose() {
    for (let i = 0; i <= looseLimit; i++) {
      const prop = i ? pocket[pocket.length - i] : ball;
      const at = prop && prop.mesh.visible && prop !== held && props.has(prop.mesh) && prop.mesh.position;
      if (!at) { looseShadows.clear(i); continue; }
      looseRay.origin = at;
      const contact = world.castRay(looseRay, 1.2, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, prop.body);
      if (!contact) { looseShadows.clear(i); continue; }
      const size = prop.item?.size, half = size ? Math.min(...size) / 2 : .12;
      const radius = size ? Math.max(size[0], size[2]) * .7 : .15;
      looseShadows.place(i, at.x, at.y - contact.timeOfImpact, at.z, radius, Math.max(0, contact.timeOfImpact - half));
      if (!i && !grounded) grounded = dirty = true;
    }
  }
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
  let baskets = 0;
  const courtVelocity = new Vector3();
  const duration = () => held === ball ? courtChargeTime : 800;
  let arc;
  function showArc(now) {
    if (!ball || held !== ball || chargeAt == null || !rim) {
      if (arc?.visible) { arc.visible = false; dirty = true; }
      return;
    }
    if (!arc) {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(72),3));
      arc = new Points(geometry, new PointsMaterial({color:0xfff7df, size:.042, transparent:true,
        opacity:.82, depthWrite:false}));
      arc.frustumCulled = false;
      scene.add(arc);
      fixtures.push(arc);
    }
    const attr = arc.geometry.attributes.position;
    shotVelocity(camera.getWorldDirection(look), (now-chargeAt)/duration(), ball.body.linvel(), courtVelocity);
    const count = courtArc(attr.array,ball.body.translation(),courtVelocity,base.y);
    arc.geometry.setDrawRange(0,count);
    attr.needsUpdate = true;
    arc.visible = dirty = true;
  }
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
    const board = new Mesh(new BoxGeometry(.95, .52, .045), lit({color: 0xd6d5ca}));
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
  // A waste bin on clear floor, off to the side of the hoop: any thrown item that drops into it
  // counts once.
  let bin = null, bins = 0;
  if (floor) for (const angle of [.8, -.8, 1.4, -1.4, 2.0, -2.0, .4, -.4]) {
    const heading = forward.clone().applyAxisAngle(up, angle);
    if (hoopHeading && heading.angleTo(hoopHeading) < .5) continue;
    if (hit(camera.position, heading, 3.4)) continue;
    const candidate = hit(target.copy(camera.position).addScaledVector(heading, 2.8), down, 2.5);
    if (!candidate || Math.abs(candidate.point.y - floor.point.y) > .15) continue;
    if (hit(target.copy(candidate.point).addScaledVector(up, .1), up, .9)) continue;
    bin = candidate.point.clone();
    break;
  }
  if (bin) {
    const binMaterial = lit({color: 0x8b98a3, roughness: .55, side: DoubleSide});
    const shell = new Mesh(new CylinderGeometry(.19, .15, .46, 20, 1, true), binMaterial);
    shell.position.copy(bin).y += .23;
    const floorDisc = new Mesh(new CylinderGeometry(.15, .15, .02, 20), binMaterial);
    floorDisc.position.copy(bin).y += .01;
    fixtures.push(shell, floorDisc);
    scene.add(shell, floorDisc);
    world.createCollider(RAPIER.ColliderDesc.cylinder(.01, .15).setTranslation(bin.x, bin.y + .01, bin.z));
    for (let i = 0; i < 10; i++) {
      const angle = i * Math.PI / 5, radius = .17;
      world.createCollider(RAPIER.ColliderDesc.cuboid(.062, .23, .012)
        .setTranslation(bin.x + Math.cos(angle) * radius, bin.y + .23, bin.z + Math.sin(angle) * radius)
        .setRotation(new Quaternion().setFromAxisAngle(up, -angle + Math.PI / 2)));
    }
  }
  const binPrecision = activities && bin && onBinPrecision ? createBinPrecisionShot(bin) : null;
  const player = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()
    .setTranslation(camera.position.x, camera.position.y - .72, camera.position.z));
  world.createCollider(RAPIER.ColliderDesc.capsule(.38, .26), player);

  function poseOf(prop) {
    const p = prop.body.translation(), q = prop.body.rotation();
    return [p.x, p.y, p.z, q.x, q.y, q.z, q.w];
  }

  // A remote owner follows the server pose. The body becomes kinematic so the local solver
  // never fights the authority; its collisions still push loose furniture out of the way.
  function followRemote(prop, item, allowGrip = false) {
    if (!prop?.body || prop === held || (!allowGrip && prop === pushing?.prop)) return false;
    wake(prop);
    liven(prop);
    prop.remoteOwner = item.owner ?? true;
    prop.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    prop.body.setTranslation({x: item.p[0], y: item.p[1], z: item.p[2]}, true);
    const [x, y, z, w] = item.q ?? [0, 0, 0, 1];
    prop.body.setRotation({x, y, z, w}, true);
    prop.body.setLinvel({x: 0, y: 0, z: 0}, false);
    prop.body.setAngvel({x: 0, y: 0, z: 0}, false);
    dirty = true;
    return true;
  }

  function placeIdle(prop, item, allowGrip = false) {
    if (!prop?.body || prop === held || (!allowGrip && prop === pushing?.prop)) return false;
    delete prop.remoteOwner;
    wake(prop);
    prop.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    prop.body.recomputeMassPropertiesFromColliders();
    prop.body.setTranslation({x: item.p[0], y: item.p[1], z: item.p[2]}, true);
    if (item.q) {
      const [x, y, z, w] = item.q;
      prop.body.setRotation({x, y, z, w}, true);
    }
    prop.body.setLinvel({x: 0, y: 0, z: 0}, true);
    prop.body.setAngvel({x: 0, y: 0, z: 0}, true);
    dirty = true;
    return true;
  }

  function cancelNetworkCoast(reconcile = true) {
    const pending = coasting;
    coasting = null;
    const item = pending?.accepted;
    if (!reconcile || !item || !pending.prop.body) return false;
    const current = poseOf(pending.prop);
    if (item.p.every((v, i) => Math.abs(v - current[i]) < .001) &&
        item.q?.every((v, i) => Math.abs(v - current[i + 3]) < .001)) return false;
    return placeIdle(pending.prop, item);
  }

  function networkCoast() {
    if (!coasting) return null;
    const {prop, until, initial, accepted} = coasting;
    if (!prop.body || prop.remoteOwner || clock() >= until) {
      cancelNetworkCoast();
      return null;
    }
    if (!accepted) return null; // Wait for the authoritative ownerless state.
    const pose = poseOf(prop);
    const qDot = Math.abs(pose[3] * initial[3] + pose[4] * initial[4] + pose[5] * initial[5] + pose[6] * initial[6]);
    if (Math.hypot(pose[0] - initial[0], pose[2] - initial[2]) > .23 ||
        Math.abs(pose[1] - initial[1]) > .07 || qDot < Math.cos(.8 / 2)) {
      cancelNetworkCoast();
      return null;
    }
    return {id: prop.id, pose, heavy: true};
  }

  function applyRemote(item, self) {
    if (!item?.id || !Array.isArray(item.p)) return false;
    if (coasting?.prop.id === item.id) {
      if (item.owner !== coasting.driver && (item.owner || item.state !== 'idle')) {
        // A fresh authority takes over immediately, even during our release.
        cancelNetworkCoast(false);
      } else if (item.state === 'idle' && !item.owner) {
        if (clock() < coasting.until) {
          coasting.accepted = item;
          // Preserve the ongoing Rapier motion now. The confirmed state is
          // cached for reconciling once the small release allowance expires.
          return false;
        }
        cancelNetworkCoast(false);
      }
    }
    if (self && item.owner === self && item.id !== pushing?.prop.id) return false;
    let prop = propById.get(item.id);
    if (!prop && deliveryTeam(item.id) && item.p.length === 3 && item.p.every(Number.isFinite)) {
      const crate = createItemMesh(item.id);
      lightSchoolMaterial(crate.material);
      prop = addProp(crate, new Vector3().fromArray(item.p), RAPIER.ColliderDesc.cuboid(.185,.14,.15),
        2.8, .1, item.id);
      prop.id = item.id;
      prop.networkCrate = true;
      propById.set(item.id, prop);
    }
    if (!prop?.body) {
      const entry = entryById.get(item.id);
      if (entry && !entry.dead && loaded.has(entry.cell)) prop = activate(entry);
    }
    if (!prop?.body) {
      // Keep the latest pose when the target furniture cell has no simulation yet.
      remoteStates.set(item.id, item);
      return false;
    }
    remoteStates.delete(item.id);
    if (prop === pushing?.prop && self) {
      applyGripSnapshot(pushing, item, self);
      if (pushing && !pushing.helper) return false;
    }
    const previous = prop.remotePose;
    if (previous?.state === item.state && previous.owner === item.owner &&
        previous.p.every((value, index) => value === item.p[index]) &&
        previous.q?.every((value, index) => value === item.q?.[index])) return false;
    if (prop === held || (prop === pushing?.prop && !pushing.helper)) return false;
    prop.remotePose = item;
    return item.state === 'idle' ? placeIdle(prop, item, true) : followRemote(prop, item, true);
  }

  function resetProps() {
    cancelNetworkCoast(false);
    if (held || pushing) release();
    networkEvents.length = 0;
    remoteStates.clear();
    for (const prop of [...props.values()]) {
      if (prop.networkCrate) {
        propById.delete(prop.id);
        discard(prop);
        continue;
      }
      const entry = prop.entry;
      if (!entry?.id) continue;
      const homeCell = cellKey(prop.home.x, prop.home.z);
      pendingColliders.delete(entry);
      setEntryCell(entry, homeCell);
      if (!prop.body || !loaded.has(homeCell)) {
        // Restore the source, not a detached converted mesh from a previous
        // round. Near cells restore the fixed collider via the stream budget.
        detachColliders(entry);
        revert(entry);
        if (loaded.has(homeCell)) pendingColliders.add(entry);
        continue;
      }
      delete prop.remoteOwner;
      delete prop.remotePose;
      // Restore authored collision behavior, not merely a sleeping body.
      // Dormant pieces may overlap by design; the next interaction re-livens it.
      prop.live = false;
      for (const collider of prop.colliders) collider.setCollisionGroups(groups.rest);
      prop.body.setLinvel({x: 0, y: 0, z: 0}, false);
      prop.body.setAngvel({x: 0, y: 0, z: 0}, false);
      park(prop);
      const rotation = {x: 0, y: 0, z: 0, w: 1};
      prop.body.setTranslation(prop.home, true);
      prop.body.setRotation(rotation, true);
      // Parked bodies do not update their visual transform in the render loop.
      prop.mesh.position.copy(prop.home);
      prop.mesh.quaternion.copy(rotation);
      prop.mesh.updateMatrixWorld(true);
      prop.moved = false;
      prop.calm = 0;
    }
    dirty = true;
  }

  function rejectItem(id) {
    if (coasting?.prop.id === id) { cancelNetworkCoast(); return true; }
    const prop = propById.get(id);
    if (!prop || (prop !== held && prop !== pushing?.prop)) return false;
    release();
    return true;
  }

  function release(reason = null, velocity = null, orderly = false) {
    if (held?.item?.throwable === false) {
      const item = held;
      held = null;
      if (flashlight) flashlight.visible = false;
      discard(item);
    }
    const leaving = held ?? pushing?.prop ?? null;
    if (leaving) {
      leaving.turn = null;
      leaving.distractionUntil = reason === 'throw' ? performance.now() + 4500 : 0;
    }
    const coast = reason === 'drop' && orderly && pushing?.cooperative && !pushing.helper &&
      pushing.crewCount === 1 && pushing.driver && !ragdoll && leaving?.body && leaving.entry?.id;
    if (coast) {
      const v = leaving.body.linvel(), a = leaving.body.angvel();
      if (Math.hypot(v.x, v.z) > .045 || Math.abs(a.y) > .05) {
        coasting = {prop: leaving, driver: pushing.driver, until: clock() + 450,
          initial: poseOf(leaving), accepted: null};
      }
    }
    if (reason === 'drop' && leaving && leaving === tennisBall) tennis.drop();
    if (held?.item) {
      held.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      held.collider.setEnabled(true);
      held.body.recomputeMassPropertiesFromColliders();
      held.mesh.visible = true;
      meshes.push(held.mesh);
    }
    if (reason && (leaving?.entry?.id || leaving?.networkCrate) && leaving.body) {
      networkEvents.push({action: reason, id: leaving.id, pose: poseOf(leaving),
        ...(velocity ? {velocity} : {}),
        ...(coast && coasting?.prop === leaving ? {coast:true} : {})});
    }
    held = null;
    // Preserve CCD after release: the piece may still carry horizontal momentum.
    pushing = null;
    chargeAt = null;
    toss = null;
    hand.visible = false;
    blockedTime = 0;
  }

  function makeItem(id, item, position) {
    const mesh = createItemMesh(id);
    lightSchoolMaterial(mesh.material);
    const [x, y, z] = item.size;
    const flips = bottleFlip && id === 'bottle';
    const shape = flips ? RAPIER.ColliderDesc.cylinder(y / 2, x / 2)
      : id === 'tennis' || id === 'apple' || id === 'paper'
        ? RAPIER.ColliderDesc.ball(x / 2)
        : RAPIER.ColliderDesc.cuboid(x / 2, y / 2, z / 2);
    const prop = addProp(mesh, position, shape, item.mass, flips ? .04 : item.bounce, id, item);
    if (flips) {
      // A flat base carries most of the bottle's mass. Damping dissipates the
      // initial spin without any prescribed orientation or landing snap.
      prop.collider.setMassProperties(item.mass, {x: 0, y: -.05, z: 0},
        {x: .00006, y: .000013, z: .00006}, {x: 0, y: 0, z: 0, w: 1});
      prop.body.recomputeMassPropertiesFromColliders();
      prop.body.setAngularDamping(9);
    }
    pocket.push(prop);
    return prop;
  }

  // Paper-plane flight: gravity stays real, lift grows with speed squared (it equals the weight
  // at 5 m/s), drag is an eighth of the lift, and the nose follows the airflow. A hard throw climbs and then
  // stalls into a glide; a soft one sinks. Nothing here is tuned per throw.
  const airflow = new Vector3(), liftAxis = new Vector3(), noseAim = new Quaternion(), forwardAxis = new Vector3(0, 0, -1);
  function glide(prop, dt) {
    const v = prop.body.linvel();
    const speed = Math.hypot(v.x, v.y, v.z);
    if (speed < .4) return;
    airflow.set(v.x / speed, v.y / speed, v.z / speed);
    liftAxis.set(0, 1, 0).addScaledVector(airflow, -airflow.y);
    const level = liftAxis.length();
    if (level > .05) {
      liftAxis.multiplyScalar(1 / level);
      const lift = Math.min(1.6, (speed / 5) ** 2) * 9.81 * level;
      const drag = lift / 8 + .06 * speed;
      force.copy(liftAxis).multiplyScalar(lift).addScaledVector(airflow, -drag).multiplyScalar(prop.mass * dt);
      prop.body.applyImpulse(force, true);
    }
    noseAim.setFromUnitVectors(forwardAxis, airflow);
    const current = prop.body.rotation();
    quaternion.set(current.x, current.y, current.z, current.w).slerp(noseAim, .22);
    prop.body.setRotation(quaternion, true);
    prop.body.setAngvel({x: 0, y: 0, z: 0}, true);
  }

  function finishPlane(prop, reason = 'interrupted') {
    if (!prop.launch) return;
    const point = prop.body.translation();
    onPlane?.(Math.hypot(point.x - prop.launch.x, point.z - prop.launch.z),
      reason !== 'watchdog' && reason !== 'interrupted');
    prop.launch = null;
    prop.body.setGravityScale(1, true);
    prop.body.setLinearDamping(prop.item?.drag ?? .18);
  }

  // ---- Cleanup of temporary objects. Only things the player spawned (wheel items, spawnItem) are
  // temporary; school furniture, the ball and hoop, and anything held are never touched. An item
  // that has not moved for `cleanupAfter` ms goes once it is out of view; one that stays in view
  // is shrunk away after a further minute, so a forgotten pile never keeps costing frames.
  const view = new Matrix4(), frustum = new Frustum(), probeSphere = {center: new Vector3(), radius: .35};
  const fading = new Map();
  let sweepClock = 0;
  function sweepTemporary(now) {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const prop of [...pocket]) {
      if (prop === held) { prop.idleSince = now; continue; }
      if (fading.has(prop) || !prop.body) continue;
      const v = prop.body.linvel();
      if (prop.idleSince == null || Math.hypot(v.x, v.y, v.z) > .12) { prop.idleSince = now; continue; }
      const idleFor = now - prop.idleSince;
      if (idleFor < cleanupAfter) continue;
      const at = prop.body.translation();
      probeSphere.center.set(at.x, at.y, at.z);
      if (!frustum.intersectsSphere(probeSphere)) discard(prop);
      else if (idleFor >= cleanupAfter + 60000) fading.set(prop, now);
    }
  }
  function fadeTemporary(now) {
    for (const [prop, since] of [...fading]) {
      const k = 1 - (now - since) / 400;
      if (prop === held || !pocket.includes(prop)) { fading.delete(prop); continue; }
      if (k <= .05) { fading.delete(prop); discard(prop); dirty = true; continue; }
      prop.mesh.scale.setScalar(k);
      dirty = true;
    }
  }

  function cancelBottleFlip(prop) {
    const result = bottleFlip?.cancel(prop);
    if (result) onBottleFlip?.(result);
  }

  function stepBottleFlip() {
    const prop = bottleFlip?.active();
    if (!prop) return;
    const v = prop.body.linvel(), a = prop.body.angvel();
    const speed = Math.hypot(v.x, v.y, v.z), spin = Math.hypot(a.x, a.y, a.z);
    let supported = false;
    if (speed <= .11 && spin <= .22 && prop.body.isEnabled()) {
      const q = prop.body.rotation();
      const up = Math.abs(bottleUpright(q));
      const [, height] = prop.item.size;
      const reach = up * height / 2 + Math.sqrt(Math.max(0, 1 - up ** 2)) * prop.item.size[0] / 2;
      const contact = world.castRayAndGetNormal(new RAPIER.Ray(prop.body.translation(), down), reach + .012,
        true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, prop.collider, player);
      // The low speed, flat surface under the bottle and dwell time jointly
      // distinguish a landing from a peak, graze, or one-frame bounce.
      supported = Boolean(contact && contact.timeOfImpact > 0 && Math.abs(contact.normal.y) >= .7);
    }
    const result = bottleFlip.update(timestep, {
      upright: bottleUpright(prop.body.rotation()), supported, speed, spin,
    });
    if (result) onBottleFlip?.(result);
  }

  function discard(prop) {
    binPrecision?.clear(prop);
    cancelBottleFlip(prop);
    if (prop === held) {
      release();
      if (!props.has(prop.mesh)) return;
    }
    if (prop === tennisBall) {
      tennisBall = null;
      tennis.discard();
    }
    finishPlane(prop);
    props.delete(prop.mesh);
    propOf.delete(prop.mesh);
    const pocketIndex = pocket.indexOf(prop), meshIndex = meshes.indexOf(prop.mesh);
    if (pocketIndex >= 0) pocket.splice(pocketIndex, 1);
    if (meshIndex >= 0) meshes.splice(meshIndex, 1);
    scene.remove(prop.mesh);
    prop.mesh.geometry.dispose();
    prop.mesh.material.dispose();
    world.removeRigidBody(prop.body);
  }

  function placeInHand(prop) {
    binPrecision?.clear(prop);
    cancelBottleFlip(prop);
    // A visible item can still be rescued during its cleanup fade. Reunite
    // the visual with the unchanged full-size collider before it can be dropped.
    if (fading.delete(prop)) prop.mesh.scale.setScalar(1);
    prop.idleSince = clock();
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
    const charge = toss?.power ?? (chargeAt == null ? 0 : Math.min(1, (now - chargeAt) / 800));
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
    // Keep the wrist upright when looking down at the landing area.
    // This is the held pose only. Once released, orientation belongs to Rapier.
    if (bottleFlip && held.name === 'bottle') {
      const pitch = Math.asin(Math.max(-1, Math.min(1, camera.getWorldDirection(look).y)));
      hand.rotation.x -= Math.max(-.9, Math.min(.9, pitch));
    }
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
    if (flashlight?.visible) {
      camera.getWorldDirection(beamDirection);
      const wall = hit(camera.position, beamDirection, 12);
      flashlight.distance = wall ? Math.min(12, Math.max(1, wall.distance + .35)) : 12;
      flashlight.position.copy(camera.position);
      flashlight.target.position.copy(camera.position).add(beamDirection);
    }
    return clearance;
  }

  const contactWorld = new Vector3(), impulsePoint = new Vector3(), contactSpeed = new Vector3();
  const gripRotation = new Quaternion(), capsuleRotation = new Quaternion(), gripInstance = new Matrix4();
  const gripOrigin = new Vector3(), gripMotion = new Vector3(), gripNormalMatrix = new Matrix3();
  const gripCapsule = new RAPIER.Capsule(.37, .25);
  const findGripBrace = createGripSurfaceProbe();
  const braceNormal = new Vector3(), braceRight = new Vector3(), braceWorld = new Vector3();
  const isFurnitureCollider = collider => entryFromCollider.has(collider.handle);

  function worldGripPoint(grab = pushing) {
    const q = grab.prop.body.rotation();
    return contactWorld.copy(grab.local).applyQuaternion(gripRotation.set(q.x, q.y, q.z, q.w))
      .add(grab.prop.body.translation());
  }

  function worldGripContact(item, local) {
    if (!finiteGripPoint(item?.p) || !Array.isArray(item?.q) || item.q.length !== 4 ||
        !item.q.every(Number.isFinite) || !finiteGripPoint(local)) return null;
    return contactWorld.fromArray(local).applyQuaternion(gripRotation.fromArray(item.q)).add(gripMotion.fromArray(item.p)).toArray();
  }

  const finiteGripPoint = xyz => Array.isArray(xyz) && xyz.length === 3 && xyz.every(Number.isFinite);

  function applyGripSnapshot(grab, item, self) {
    if (!self || !Array.isArray(item.grips) && item.state === 'push') return;
    const mine = item.grips?.find(g => g.id === self);
    if (item.owner === self) {
      if (mine) {
        grab.helperAck = true;
        grab.crewCount = item.grips.length;
        grab.driver = self;
      }
      if (grab.helper) {
        // Transfer the sole simulation from the last verified authority pose.
        // The helper was a spectator until this transition.
        placeIdle(grab.prop, item, true);
        delete grab.prop.remoteOwner;
        delete grab.prop.remotePose;
        grab.prop.body.enableCcd(true);
        grab.link = createGripLink(worldGripPoint(grab));
        grab.helper = false;
      }
      const active = new Set();
      for (const grip of (item.grips ?? []).slice(0, 3)) {
        if (grip.id === self || typeof grip.id !== 'string' || !finiteGripPoint(grip.local) ||
            !Array.isArray(grip.step) || grip.step.length !== 2 || !grip.step.every(Number.isFinite) ||
            !Number.isFinite(grip.stamp)) continue;
        active.add(grip.id);
        let helper = grab.helpers.get(grip.id);
        if (!helper) {
          helper = {prop: grab.prop, local: new Vector3().fromArray(grip.local), stamp: null, fresh: false, age: 0};
          helper.link = createGripLink(worldGripPoint(helper));
          grab.helpers.set(grip.id, helper);
        }
        if (helper.stamp != null && helper.stamp >= grip.stamp) continue;
        helper.span = helper.stamp == null ? .10 : Math.max(.033, Math.min(.21, (grip.stamp - helper.stamp) / 1000));
        helper.stamp = grip.stamp;
        helper.step = grip.step;
        helper.fresh = true;
      }
      for (const id of grab.helpers.keys()) if (!active.has(id)) grab.helpers.delete(id);
    } else if (mine && item.owner) {
      grab.crewCount = item.grips.length;
      // The local helper holds hands only. The owner owns all physical motion.
      grab.helper = true;
      grab.helperAck = true;
      grab.helpers.clear();
    } else if (grab.helperAck) {
      // Authority expired/removed this grip. A pending join has no ack yet
      // and a legacy exclusive server never supplies a grip list.
      release();
    }
  }

  function startPush(prop, point, helper, contact, cooperative) {
    if (!(point && Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z))) return false;
    const separation = Math.hypot(point.x - camera.position.x, point.z - camera.position.z);
    if (separation > gripReach) return false;
    const rotation = prop.body.rotation();
    const local = new Vector3().copy(point).sub(prop.body.translation())
      .applyQuaternion(gripRotation.set(rotation.x, rotation.y, rotation.z, rotation.w).invert());
    let normal, brace, braceNormals;
    if (contact?.face?.normal) {
      transform.copy(contact.object.matrixWorld);
      if (contact.instanceId != null && contact.object.isInstancedMesh) {
        contact.object.getMatrixAt(contact.instanceId, gripInstance);
        transform.multiply(gripInstance);
      }
      braceNormal.copy(contact.face.normal).applyNormalMatrix(gripNormalMatrix.getNormalMatrix(transform));
      // Double-sided fabric can report an away-facing triangle; probe from
      // the visible side, not through the backside of the furniture.
      if (braceWorld.subVectors(camera.position, point).dot(braceNormal) < 0) braceNormal.negate();
      normal = braceNormal.clone().applyQuaternion(gripRotation);
      braceRight.set(1, 0, 0).transformDirection(camera.matrixWorld);
      // The local renderer already owns the converted child meshes, but their
      // world matrices can lag one frame behind a just-received remote pose.
      prop.mesh.position.copy(prop.body.translation());
      prop.mesh.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
      prop.mesh.updateMatrixWorld(true);
      braceNormals = {left: null, right: null};
      brace = findGripBrace(prop.parts, point, braceNormal, braceRight, null, braceNormals);
      for (const side of ['left', 'right']) if (brace[side]) {
        brace[side].sub(prop.body.translation()).applyQuaternion(gripRotation);
        braceNormals[side]?.applyQuaternion(gripRotation);
      }
    }
    pushing = {prop, local, normal, brace, braceNormals, reach: Math.min(gripReach + .16, Math.max(1.12, separation + .32)),
      link: createGripLink(point), helper, cooperative, helpers: new Map(), unsupported: 0, blocked: 0, surface: 'hard', impact: 0};
    if (!helper) {
      prop.body.enableCcd(true);
      prop.body.wakeUp();
    }
    return true;
  }

  function gripContact() {
    if (!pushing) return null;
    const {prop, local, link, normal, brace, braceNormals} = pushing;
    const world = worldGripPoint().toArray();
    const measurement = point => point && braceWorld.copy(point).applyQuaternion(gripRotation)
      .add(prop.body.translation()).toArray();
    return {id: prop.id, local: local.toArray(), world,
      normal: normal && gripMotion.copy(normal).applyQuaternion(gripRotation).toArray(),
      ...(brace ? {brace: {left:measurement(brace.left),right:measurement(brace.right)}} : {}),
      ...(braceNormals ? {braceNormals: {
        left: braceNormals.left && braceWorld.copy(braceNormals.left).applyQuaternion(gripRotation).toArray(),
        right: braceNormals.right && braceWorld.copy(braceNormals.right).applyQuaternion(gripRotation).toArray(),
      }} : {}),
      effort: link.effort, stretch: link.stretch, jammed: pushing.strain > .16,
      helper: pushing.helper, crew: pushing.crewCount ?? 1};
  }

  function limitGripTravel(dx, dz, eye, flight = false, dy = 0) {
    if ((!pushing && !flight) || ![eye, dx, dy, dz].every(Number.isFinite)) return 1;
    if (Math.hypot(dx, dy, dz) < .00001) return 1;
    gripOrigin.copy(camera.position).y -= eye * .46;
    gripMotion.set(dx, dy, dz);
    // The walking camera is kinematic. Sweep its actual body envelope against
    // dynamic and parked furniture, while normal locomotion handles the map.
    const contact = world.castShape(gripOrigin, capsuleRotation, gripMotion, gripCapsule, .005, 1, false,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, player, isFurnitureCollider);
    return contact ? Math.max(0, Math.min(1, contact.time_of_impact)) : 1;
  }

  function supportedHeavy(prop) {
    // Use actual solver contacts, not a ray through the centre of a desk:
    // compound feet may support a desk where its centre is over empty space.
    let supported = false;
    for (const collider of prop.colliders) {
      world.contactPairsWith(collider, other => {
        const body = other.parent();
        if (supported || (body && !body.isFixed())) return;
        world.contactPair(collider, other, (manifold, flipped) => {
          const up = manifold.normal().y * (flipped ? 1 : -1);
          if (up <= .60) return;
          // Geometric contacts are available even when this Rapier build
          // exposes an empty solver-contact list after a substep.
          for (let i = 0; i < manifold.numContacts(); i++) {
            if (manifold.contactDist(i) <= .012) {
              supported = true;
              const friction = floorFriction.get(other.handle) ?? .77;
              if (pushing.friction !== friction) {
                // Leave light objects and the existing static floor untouched.
                // Alter only the bulky prop, so its solved contacts reflect the
                // authored material while it keeps coasting after release.
                pushing.friction = friction;
                const materialFriction = Math.max(.3, Math.min(1.02, .68 + 2 * (friction - .77)));
                for (const part of prop.colliders) part.setFriction(materialFriction);
              }
              pushing.surface = friction > .90 ? 'soft' : friction > .80 ? 'wood' : 'hard';
              return;
            }
          }
        });
      });
      if (supported) break;
    }
    return supported;
  }

  function prepareHeavyFrame(frame, dt) {
    if (!frame) { release('drop'); return; }
    const point = worldGripPoint();
    const {reach, link} = pushing;
    if (Math.hypot(point.x - camera.position.x, point.z - camera.position.z) > reach ||
        Math.abs(point.y - camera.position.y) > 1.85) { release('drop'); return; }
    const dx = point.x - camera.position.x, dy = point.y - camera.position.y, dz = point.z - camera.position.z;
    const distance = Math.hypot(dx, dy, dz);
    const obstruction = distance > .2 && hit(camera.position, gripMotion.set(dx, dy, dz).multiplyScalar(1 / distance), distance - .07);
    if (obstruction && propOf.get(obstruction.object) !== pushing.prop) pushing.blocked += dt;
    else pushing.blocked = 0;
    if (pushing.blocked > .18) { release('drop'); return; }
    // The hand stays braced during a pivot even if the feet stop.
    moveGripGoal(link, point, camera.position, pushing.prop.turn && !frame.active
      ? {...frame, active:true, dx:0, dz:0} : frame, dt);
  }

  function applyGripForce(grab) {
    const body = grab.prop.body;
    const point = worldGripPoint(grab);
    // Same surface X/Z yields real yaw torque at corners. Use the mass-centre
    // height to avoid tipping or pitching a floor-bound prop with the mouse.
    impulsePoint.copy(point).y = body.worldCom().y;
    body.velocityAtPoint(impulsePoint, contactSpeed);
    gripImpulse(grab.link, point, contactSpeed, timestep, force);
    if (force.lengthSq() > 1e-8) body.applyImpulseAtPoint(force, impulsePoint, true);
  }

  function moveHeavyFurniture() {
    const {prop, link, helper, helpers} = pushing;
    if (helper) return;
    if (!supportedHeavy(prop) || Math.abs(prop.body.linvel().y) > .52) {
      link.effort = 0;
      // Rapier needs a first fixed step at an authored spawn to discover
      // geometric foot contacts; brief bumps may also transiently lose them.
      if ((pushing.unsupported += timestep) > .20) release('drop');
      return;
    }
    pushing.unsupported = 0;
    if (link.active) applyGripForce(pushing);
    stepTurn(prop, timestep, true);
    const v = prop.body.linvel();
    pushing.strain = link.stretch > .55 && Math.hypot(v.x, v.z) < .12 ? (pushing.strain || 0) + timestep : 0;
    for (const helper of helpers.values()) {
      const point = worldGripPoint(helper);
      if (helper.fresh) {
        const [dx, dz] = helper.step;
        // Server snapshots carry a bounded actual displacement sample. Consume
        // each stamp once, never one additional impulse per duplicate packet.
        moveGripGoal(helper.link, point, point, {dx, dz, active: Math.hypot(dx, dz) > .002}, helper.span);
        helper.fresh = false;
        helper.age = 0;
      } else if ((helper.age += timestep) > .12) {
        moveGripGoal(helper.link, point, point, {active: false}, timestep);
      }
      if (helper.link.active) applyGripForce(helper);
    }
  }

  function gripAudio() {
    if (!pushing || pushing.helper) return null;
    const {prop, link, surface} = pushing;
    const v = prop.body.linvel(), world = prop.body.translation();
    const impact = pushing.impact;
    pushing.impact = 0;
    const speed = Math.hypot(v.x, v.z, prop.body.angvel().y * .42);
    return {world: [world.x, world.y, world.z], speed, mass: prop.mass,
      surface, effort: link.effort, impact, blocked: pushing.strain > .16};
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
    for (const {entries} of loaded.values()) {
      for (const {mass, colliders} of entries) {
        if (!colliders || mass < 2) continue;
        for (const collider of colliders) if (collider.intersectsShape(shape, centre, quaternion)) return true;
      }
    }
    return false;
  }

  // ---- Ragdoll. Eleven jointed segments simulated in the same world. The camera rides on the
  // head, the capsule is switched off, and when the body has settled the player stands up where
  // the pelvis ended (moved to the nearest clear spot).
  const segmentSpec = [
    // name, [x, y, z], shape, colour, mass
    ['pelvis', [0, .98, 0], ['box', .16, .09, .09], 0x171c28, 11],
    ['torso', [0, 1.27, 0], ['box', .17, .21, .09], 0x18243b, 18],
    ['head', [0, 1.6, 0], ['ball', .11], 0xc48c69, 4.5],
    ['thighL', [-.09, .69, 0], ['capsule', .15, .08], 0x171c28, 7],
    ['thighR', [.09, .69, 0], ['capsule', .15, .08], 0x171c28, 7],
    ['shinL', [-.09, .27, 0], ['capsule', .15, .06], 0x171c28, 4],
    ['shinR', [.09, .27, 0], ['capsule', .15, .06], 0x171c28, 4],
    ['armL', [-.24, 1.32, 0], ['capsule', .12, .05], 0x18243b, 2.2],
    ['armR', [.24, 1.32, 0], ['capsule', .12, .05], 0x18243b, 2.2],
  ];
  const jointSpec = [
    ['pelvis', 'torso', [0, .09, 0], [0, -.21, 0]],
    ['torso', 'head', [0, .21, 0], [0, -.12, 0]],
    ['pelvis', 'thighL', [-.09, -.08, 0], [0, .21, 0]],
    ['pelvis', 'thighR', [.09, -.08, 0], [0, .21, 0]],
    ['thighL', 'shinL', [0, -.21, 0], [0, .21, 0]],
    ['thighR', 'shinR', [0, -.21, 0], [0, .21, 0]],
    ['torso', 'armL', [-.19, .17, 0], [0, .12, 0]],
    ['torso', 'armR', [.19, .17, 0], [0, .12, 0]],
  ];
  let ragdoll = null;
  const rig = {quaternion: new Quaternion(), turn: new Quaternion(), head: new Vector3(), forward: new Vector3()};

  function startRagdoll({feet, yaw = 0, velocity: carried = null, impulse = null, quiet = false} = {}) {
    if (ragdoll) return false;
    cancelNetworkCoast();
    release('drop');
    const facing = new Quaternion().setFromAxisAngle(up, yaw);
    const segments = new Map(), visuals = [];
    for (const [name, at, shape, colour, mass] of segmentSpec) {
      const place = new Vector3(...at).applyQuaternion(facing).add(feet);
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(place.x, place.y, place.z).setRotation(facing).setCcdEnabled(true)
        .setLinearDamping(.25).setAngularDamping(1.4));
      let collider, geometry;
      if (shape[0] === 'box') {
        collider = RAPIER.ColliderDesc.cuboid(shape[1], shape[2], shape[3]);
        geometry = new BoxGeometry(shape[1] * 2, shape[2] * 2, shape[3] * 2);
      } else if (shape[0] === 'ball') {
        collider = RAPIER.ColliderDesc.ball(shape[1]);
        geometry = new SphereGeometry(shape[1], 12, 8);
      } else {
        collider = RAPIER.ColliderDesc.capsule(shape[1], shape[2]);
        geometry = new CapsuleGeometry(shape[2], shape[1] * 2, 3, 8);
      }
      const shapeCollider = world.createCollider(collider.setMass(mass).setFriction(.9).setRestitution(.05), body);
      const mesh = new Mesh(geometry, lit({color: colour, roughness: .85}));
      mesh.visible = name !== 'head';
      mesh.position.copy(place);
      mesh.quaternion.copy(facing);
      scene.add(mesh);
      segments.set(name, {body, mesh, collider: shapeCollider});
      visuals.push(mesh);
    }
    for (const [a, b, anchorA, anchorB] of jointSpec) {
      const data = RAPIER.JointData.spherical({x: anchorA[0], y: anchorA[1], z: anchorA[2]}, {x: anchorB[0], y: anchorB[1], z: anchorB[2]});
      // The descriptor does not configure contact filtering. Adjacent body
      // shapes overlap at each joint and must not fight its anchor constraint.
      world.createImpulseJoint(data, segments.get(a).body, segments.get(b).body, true)
        .setContactsEnabled(false);
    }
    const push = new Vector3();
    if (carried) push.add(carried);
    if (impulse) push.add(impulse);
    for (const {body} of segments.values()) {
      body.setLinvel({x: push.x, y: push.y, z: push.z}, true);
      body.setAngvel({x: (Math.random() - .5) * 3, y: (Math.random() - .5) * 2, z: (Math.random() - .5) * 3}, true);
    }
    player.setEnabled(false);
    ragdoll = {segments, visuals, feet: feet.clone(), yaw, time: 0, calm: 0, startedAt: clock(), quaternion: new Quaternion(), ready: false};
    if (onRagdollContact && !quiet) ragdoll.contact = createRagdollContact(world, segments, onRagdollContact);
    return true;
  }

  // A consenting carried player follows the room authority's accepted ground
  // anchor without running contact physics through nearby furniture.
  function moveRagdollAnchor(feet, carrying) {
    if (!ragdoll) return false;
    ragdoll.contact?.cancel();
    const entering = carrying && !ragdoll.carrying;
    if (!carrying && ragdoll.carrying) ragdoll.afterCarry = true;
    const dx = feet[0] - ragdoll.feet.x, dy = feet[1] - ragdoll.feet.y, dz = feet[2] - ragdoll.feet.z;
    const pelvis = ragdoll.segments.get('pelvis').body.translation();
    const offsetX = entering ? ragdoll.feet.x - pelvis.x : 0;
    const offsetZ = entering ? ragdoll.feet.z - pelvis.z : 0;
    for (const {body} of ragdoll.segments.values()) {
      if (carrying) body.setEnabled(false);
      const at = body.translation();
      body.setTranslation({x: at.x + dx + offsetX, y: at.y + dy, z: at.z + dz + offsetZ}, false);
      body.setLinvel({x: 0, y: 0, z: 0}, false);
      body.setAngvel({x: 0, y: 0, z: 0}, false);
      if (!carrying) body.setEnabled(true);
    }
    ragdoll.feet.fromArray(feet);
    ragdoll.carrying = carrying;
    dirty = true;
    return true;
  }

  function stepRagdoll(dt) {
    if (!ragdoll) return;
    ragdoll.time += dt;
    let fastest = 0;
    for (const {body, mesh} of ragdoll.segments.values()) {
      const p = body.translation(), q = body.rotation(), v = body.linvel();
      mesh.position.set(p.x, p.y, p.z);
      mesh.quaternion.set(q.x, q.y, q.z, q.w);
      mesh.updateMatrixWorld(true);
      fastest = Math.max(fastest, Math.hypot(v.x, v.y, v.z));
    }
    ragdoll.calm = fastest < .45 ? ragdoll.calm + dt : 0;
    // A slow renderer can be several real seconds into the fall with little
    // simulated time left. Allow recovery after the watchdog and a few
    // physics steps, without changing clearance or room stand validation.
    const settled = ragdoll.time > .9 && (ragdoll.calm > .5 || ragdoll.time > 3.2);
    const watchdog = ragdoll.time >= .10 && clock() - ragdoll.startedAt >= 4500;
    ragdoll.ready = settled || watchdog;
    // The elapsed-time watchdog enables the recovery UI even in mid-air on
    // a slow renderer. Only physically settled falls retire this contact probe.
    if (settled) ragdoll.contact?.cancel();
    dirty = true;
  }

  // The head's pose for the camera, smoothed so the tumble is readable and not nauseating.
  function ragdollPose(position, quaternionOut, smoothing = .14) {
    if (!ragdoll) return false;
    const head = ragdoll.segments.get('head').body;
    const p = head.translation(), q = head.rotation();
    position.set(p.x, p.y + .03, p.z);
    rig.quaternion.set(q.x, q.y, q.z, q.w);
    ragdoll.quaternion.slerp(rig.quaternion, ragdoll.time === 0 ? 1 : smoothing);
    quaternionOut.copy(ragdoll.quaternion);
    return true;
  }

  // Retain the client's original 1.8 m ray from 5 cm above the floor.
  const standClear = createRagdollClearance((from, to) =>
    !hit(from, up, to.y - from.y) && !hit(to, down, to.y - from.y), 1.85);

  // Where to stand: under the pelvis if there is room, otherwise the nearest clear spot.
  function standingSpot() {
    const pelvis = ragdoll.segments.get('pelvis').body.translation();
    const drop = ragdoll.afterCarry ? ragdoll.feet : null;
    // Joint contact impulses can shift the client-only puppet after release.
    // Use its settled pose nearby, but do not let it choose a different floor
    // or a recovery point far from the last accepted carry anchor.
    const radiusSq = 1.2 ** 2;
    const slipped = drop && ((pelvis.x - drop.x) ** 2 + (pelvis.z - drop.z) ** 2 > radiusSq ||
      Math.abs(pelvis.y - drop.y) > 1.2);
    const centers = slipped ? [drop] : drop ? [pelvis, drop] : [pelvis];
    rig.forward.set(0, 0, -1).applyQuaternion(ragdoll.segments.get('torso').mesh.quaternion);
    const yaw = Math.atan2(-rig.forward.x, -rig.forward.z);
    for (const center of centers) {
      for (const radius of [0, .4, .8, 1.2]) {
        for (let i = 0; i < (radius ? 8 : 1); i++) {
          const angle = i * Math.PI / 4;
          const x = center.x + Math.cos(angle) * radius, z = center.z + Math.sin(angle) * radius;
          if (drop && (x - drop.x) ** 2 + (z - drop.z) ** 2 > radiusSq) continue;
          const ground = hit(target.set(x, center.y + .5, z), down, 3);
          if (!ground || ground.point.y > center.y + .4 || (drop && Math.abs(ground.point.y - drop.y) > .4)) continue;
          if (!standClear(x, ground.point.y, z)) continue;
          return {x, y: ground.point.y, z, yaw};
        }
      }
    }
    return standClear(ragdoll.feet.x, ragdoll.feet.y, ragdoll.feet.z)
      ? {x: ragdoll.feet.x, y: ragdoll.feet.y, z: ragdoll.feet.z, yaw} : null;
  }

  function endRagdoll(acceptedSpot) {
    if (!ragdoll) return null;
    const spot = acceptedSpot ?? standingSpot() ?? {
      x: ragdoll.feet.x, y: ragdoll.feet.y, z: ragdoll.feet.z, yaw: ragdoll.yaw,
    };
    for (const {body, mesh} of ragdoll.segments.values()) {
      scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
      world.removeRigidBody(body);
    }
    ragdoll = null;
    player.setEnabled(true);
    dirty = true;
    return spot;
  }

  return {
    hasHoop: Boolean(rim),
    courtTarget() {
      if (!ball || !rim) return null;
      return held === ball ? rim : ball.body.translation();
    },
    hasBin: Boolean(bin),
    refreshGeometryNear(position) {
      const keys = new Set();
      for (const dx of [-1.5, 1.5]) for (const dz of [-1.5, 1.5]) keys.add(cellKey(position.x + dx, position.z + dz));
      for (const key of keys) {
        cellGeometry.delete(key);
        if (cellPreparation?.key === key) {
          removeCellGeometry(cellPreparation.cell);
          cellPreparation = null;
        }
        if (loaded.has(key)) refreshCells.add(key);
      }
      streamClock = 0;
    },
    startRagdoll, ragdollPose, endRagdoll, moveRagdollAnchor,
    ragdollStandingSpot: () => ragdoll?.ready ? standingSpot() : null,
    ragdollActive: () => Boolean(ragdoll),
    ragdollReady: () => Boolean(ragdoll?.ready),
    cancelCharge() { chargeAt = null; toss = null; tennis?.cancelReach(); },
    canCatch() { return Boolean(!held && !pushing && !ragdoll && tennisBall && tennis?.tracking()); },
    reachForBall() { return this.canCatch() && tennis.reach(); },
    stopDrawing,
    canErase: () => Boolean(eraserContact()),
    erase,
    draw,
    doorBlocked,
    toggleFlashlight() {
      if (held?.name !== 'flashlight') return false;
      if (!flashlight) {
        flashlight = new SpotLight(0xffefd6, 42, 12, .34, .55, 2);
        flashlight.visible = false;
        scene.add(flashlight, flashlight.target);
      }
      flashlight.visible = !flashlight.visible;
      if (flashlight.visible) moveHand(performance.now());
      dirty = true;
      return true;
    },
    equip(id) {
      const item = schoolItems[id];
      if (!item || toss) return false;
      if (id === 'tennis' && tennisBall) discard(tennisBall);
      if (held?.item && !held.launched) discard(held);
      else release('drop');
      while (pocket.length >= maxItems) discard(pocket[0]);
      if (item.throwable !== false) prepareThrowArea();
      const prop = makeItem(id, item, camera.position);
      if (tennis && id === 'tennis') {
        tennisBall = prop;
        tennis.select();
      }
      placeInHand(prop);
      return true;
    },
    // Puts an item into the world without a hand: events, tests and the Director use it.
    spawnItem(id, position, velocity = null) {
      const item = schoolItems[id];
      if (!item || item.throwable === false) return null;
      while (pocket.length >= maxItems) discard(pocket[0]);
      const key = cellKey(position.x, position.z);
      if (!loaded.has(key)) loadCell(key);
      const prop = makeItem(id, item, position);
      prop.launched = true;
      if (velocity) prop.body.setLinvel({x: velocity.x, y: velocity.y, z: velocity.z}, true);
      return prop.mesh;
    },
    coverAvailable(id) {
      const entry = entryById.get(id);
      const prop = entry?.prop;
      return Boolean(entry && (!prop || (!prop.remoteOwner && prop !== held && prop !== pushing?.prop &&
        prop.mesh.position.distanceToSquared(entry.home) < .05 ** 2 && Math.abs(prop.mesh.quaternion.w) > .998)));
    },
    canDraw() {
      if (held?.name !== 'chalk') return false;
      const contact = hit(camera.position, camera.getWorldDirection(look), 1.9);
      return isChalkBoard(contact?.object);
    },
    aim() {
      const aimed = aimedAt(1.9);
      const prop = aimed?.prop ?? aimed?.entry;
      return prop ? {name: prop.name, mass: prop.mass, heavy: prop.mass > 20,
        id: prop.id ?? prop.entry?.id ?? null, remote: Boolean(prop.remoteOwner)} : null;
    },
    gripContact,
    gripAudio,
    worldGripContact,
    limitGripTravel,
    heldInfo() {
      if (!held) return pushing
        ? {name: pushing.prop.name, mass: pushing.prop.mass, heavy: true, charge: 0}
        : null;
      return {
        name: held.name, mass: held.mass, heavy: false, furniture: Boolean(held.entry), charging: chargeAt != null && !toss,
        bottleFlip: Boolean(bottleFlip && held.name === 'bottle'),
        ...(held.name === 'flashlight' ? {flashlightOn: Boolean(flashlight?.visible)} : {}),
        charge: chargeAt == null ? 0 : Math.min(1, (performance.now() - chargeAt) / duration()),
      };
    },
    // The local review hook uses the same ray and catalogue as the context prompt.
    reviewFurniture() {
      const aimed = aimedAt(1.9);
      return {
        aimed: entries.indexOf(aimed?.entry ?? aimed?.prop?.entry),
        entries: entries.map(({name, box, centre, parts, prop}, id) => ({
          id, name, centre, min: box.min, max: box.max, parts: parts.length, visual: prop?.mesh,
        })),
      };
    },
    // Pieces the map yielded: whole furniture accepted, and what stayed static and why.
    pieces() { return {...pieceStats}; },
    stats() {
      let sleeping = 0, awake = 0, awakeFurniture = 0, frozen = 0, restless = 0;
      for (const prop of props.values()) {
        if (!prop.body || prop.parked) frozen++;
        else if (prop.body.isSleeping()) sleeping++;
        else {
          awake++;
          if (prop.entry) awakeFurniture++;
          const v = prop.body.linvel(), a = prop.body.angvel();
          restless = Math.max(restless, Math.hypot(v.x, v.y, v.z), Math.hypot(a.x, a.y, a.z));
        }
      }
      return {temporary: pocket.length, bodies: props.size, physicsBodies: world.bodies.len(), sleeping, awake, awakeFurniture, frozen, restless: +restless.toFixed(3), cells: loaded.size, furniture: converted, pieces: {...pieceStats}, ragdoll: Boolean(ragdoll), holding: held?.name ?? pushing?.prop.name ?? null};
    },
    // Network hooks: the owner streams this pose, everybody else applies the authority's copy.
    networkState() {
      const prop = held ?? pushing?.prop;
      if (!(prop?.entry?.id || prop?.networkCrate) || !prop.body || pushing?.helper) return null;
      return {id: prop.id, pose: poseOf(prop), heavy: Boolean(pushing)};
    },
    holdsItem(id) { return (held ?? pushing?.prop)?.id === id; },
    drainNetworkEvents() { return networkEvents.splice(0); },
    applyRemote,
    resetProps,
    rejectItem,
    networkCoast,
    cancelNetworkCoast,
    drop(orderly = false) {
      if (!orderly && coasting) cancelNetworkCoast();
      release('drop', null, orderly);
    },
    grab(gravity, cooperative = false) {
      cancelNetworkCoast();
      if (held || pushing) { release('drop'); return true; }
      const aimed = aimedAt(gravity ? 4 : 1.9);
      const entry = aimed?.entry ?? aimed?.prop?.entry;
      const prop = entry ? activate(entry) : aimed?.prop;
      if (!prop?.body) return false;
      // A piece another player owns belongs to them until the authority releases it.
      if (prop.remoteOwner && !(cooperative && prop.mass > 20)) return false;
      if (!prop.remoteOwner) delete prop.remotePose;
      flushSources();
      prop.body.wakeUp();
      if (prop.mass > 20) {
        if (!startPush(prop, aimed.point, Boolean(prop.remoteOwner), aimed.contact, cooperative)) return false;
        if (prop.entry?.id) networkEvents.push({action: 'grab', id: prop.id, pose: poseOf(prop), heavy: true, contact: pushing.local.toArray()});
        return true;
      }
      if (prop.item) {
        finishPlane(prop);
        if (prop === tennisBall) tennis.retrieve();
        placeInHand(prop);
      } else {
        carryDistance = prop.mass <= 5 ? 1.15 : 1.48;
        held = prop;
        networkEvents.push({action: 'grab', id: prop.id, pose: poseOf(prop), heavy: false});
      }
      return true;
    },
    // Scroll and rotate while carrying: how far in front of the player, and a turn about the vertical.
    adjustHold({distance = 0, turn = 0} = {}) {
      if (pushing) return !pushing.helper && requestTurn(pushing.prop, turn);
      if (!held || held.item) return false;
      carryDistance = Math.max(.9, Math.min(2.4, carryDistance + distance));
      if (turn) requestTurn(held, turn);
      return true;
    },
    charge(time) {
      if (!held || held.item?.throwable === false || held.mass > 20 || chargeAt != null || toss) return false;
      chargeAt = time;
      return true;
    },
    throw(time) {
      if (!held || held.item?.throwable === false || chargeAt == null || toss) return;
      camera.getWorldDirection(look);
      const power = Math.min(1, Math.max(0, (time - chargeAt) / duration()));
      if (held.item) {
        toss = {elapsed: 0, power};
        return;
      }
      if (held === ball) {
        const v = ball.body.linvel();
        shotVelocity(look, power, v, courtVelocity);
        // Push off from the current spring position. Never move the ball
        // across a wall or set the result of a shot.
        ball.body.applyImpulse(force.copy(courtVelocity).sub(v).multiplyScalar(ball.mass), true);
        ball.body.applyTorqueImpulse(force.set(look.z,0,-look.x).multiplyScalar(.016), true);
        onThrow?.({pan:panFor(ball.body.translation()),speed:courtVelocity.length()});
        release('throw',courtVelocity.toArray());
        return;
      }
      // Heavier pieces leave the hand slower: 5 kg or less gets the full 2-7 m/s.
      const speed = (2 + power * 5) * Math.sqrt(Math.min(1, 5 / held.mass));
      const velocity = [look.x * speed, look.y * speed, look.z * speed];
      held.body.wakeUp();
      held.body.applyImpulse(look.multiplyScalar(speed * held.mass), true);
      onThrow?.({pan: panFor(held.body.translation()), speed});
      release('throw', velocity);
    },
    update(dt, eye, gripFrame = null) {
      accumulator = Math.min(accumulator + dt, .08);
      dirty = false;
      stepRagdoll(dt);
      const now = performance.now();
      if (coasting && clock() >= coasting.until) cancelNetworkCoast();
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
              prop.body.setGravityScale(1, true);
              prop.body.setLinearDamping(.02);
              prop.flight = 0;
              prop.launchedAt = now;
              onPlane?.();
            }
            prop.mesh.visible = true;
            prop.launched = true;
            if (binPrecision) {
              target.copy(camera.position).y -= eye;
              binPrecision.launch(prop, target);
            }
            const flip = bottleFlip && prop.name === 'bottle' ? bottleFlipLaunch(heading, toss.power) : null;
            release();
            prop.distractionUntil = now + 4500;
            if (flip) {
              prop.body.setLinvel(flip.linear, true);
              prop.body.setAngvel(flip.angular, true);
              onBottleFlip?.(bottleFlip.start(prop));
            } else {
              heading.y += prop.name === 'plane' ? .06 : .12;
              prop.body.setLinvel(heading.normalize().multiplyScalar(speed), true);
              if (prop === tennisBall) tennis.launch();
              if (prop.name !== 'plane') prop.body.setAngvel({x: 4 + speed, y: -3, z: 2}, true);
            }
            onThrow?.({pan: panFor(prop.body.translation()), speed});
          }
        }
      }
      if (pocket.length || fading.size) {
        const stamp = clock();
        fadeTemporary(stamp);
        if (stamp - sweepClock >= 1000) { sweepClock = stamp; sweepTemporary(stamp); }
      }
      streamClock -= dt;
      if (streamClock <= 0) {
        planStream();
        streamClock = .25;
      }
      streamFrame();
      for (const cell of loaded.values()) updateDoors(cell);
      if (cellPreparation) updateDoors(cellPreparation.cell);
      target.copy(camera.position).y -= eye * .46;
      player.setNextKinematicTranslation(target);
      if (pushing) prepareHeavyFrame(gripFrame, dt);
      let awakened = 0;
      while (accumulator >= timestep) {
        if (pushing) moveHeavyFurniture();
        if (held && !held.item) {
          camera.getWorldDirection(look);
          const obstacle = hit(camera.position, look, carryDistance + .14);
          // A desk or a wall ahead: draw the thing closer instead of losing it.
          const ahead = obstacle && propOf.get(obstacle.object) !== held;
          const reach = ahead ? Math.max(.45, Math.min(carryDistance, obstacle.distance - .22)) : carryDistance;
          // It slips only when the building stands between it and the hand. Furniture
          // does not count: a chair under a desk comes out with a step back.
          const away = force.subVectors(held.body.translation(), camera.position).length();
          const between = (ahead || away > carryDistance + .5) && away > .35 && hit(camera.position, force.divideScalar(away), away - .12);
          if (between && !furnishing(between.object) || away > carryDistance + 1.6) blockedTime += timestep;
          else blockedTime = 0;
          if (blockedTime > 1.1) release('drop');
          if (held) {
            stepTurn(held, timestep, false);
            target.copy(camera.position).addScaledVector(look, reach);
            if (held === ball) {
              // Keep the crosshair clear. Only move the spring goal, so
              // a close wall, the floor and the player still limit the hand.
              target.y -= .34 * Math.max(0,1-Math.abs(look.y)**3);
            }
            force.subVectors(target, held.body.translation()).multiplyScalar(78)
              .addScaledVector(velocity.copy(held.body.linvel()), -17);
            force.y += 9.81;
            held.body.applyImpulse(force.clampLength(0, 45).multiplyScalar(held.mass * timestep), true);
          }
        }
        for (const prop of props.values()) {
          if (!prop.body || prop.parked) continue;
          const v = prop.body.linvel();
          prop.speed = Math.hypot(v.x, v.y, v.z);
        }
        for (const prop of props.values()) if (prop.launch && prop.body) glide(prop, timestep);
        const tennisFlight = tennisBall?.body && tennisBall !== held && tennis.tick(timestep);
        if (tennisFlight) beforeTennis.copy(tennisBall.body.linvel());
        const gripVelocity = pushing?.prop.body.linvel();
        // Test only displacement produced by this free-ball physics substep.
        const beforeBasket = ball && rim && held !== ball && ball.body.translation();
        const binAttempt = binPrecision?.item;
        const beforeBin = binAttempt?.body.translation();
        const fallContact = ragdoll?.contact;
        fallContact?.beforeStep(timestep);
        world.step();
        fallContact?.afterStep();
        if (binAttempt) {
          let touched = false;
          world.contactPairsWith(binAttempt.collider, other => {
            if (other.isSensor()) return;
            world.contactPair(binAttempt.collider, other, manifold => { touched ||= manifold.numSolverContacts() > 0; });
          });
          const distance = binPrecision.step(binAttempt, beforeBin, binAttempt.body.translation(), timestep, touched);
          if (distance !== null) onBinPrecision(distance);
        }
        if (gripVelocity && pushing && !pushing.helper) {
          const v = pushing.prop.body.linvel();
          const lost = Math.hypot(gripVelocity.x, gripVelocity.z) - Math.hypot(v.x, v.z);
          if (lost > .22) pushing.impact = Math.max(pushing.impact, Math.min(1, (lost - .15) * .75));
        }
        stepBottleFlip();
        if (tennisFlight) {
          const after = tennisBall.body.linvel();
          if (onTennisVolley && tennisHasSupport(world, tennisBall.body, tennisBall.collider, player, tennisBall.item.size[1] / 2))
            tennis.noteFloor();
          let impact = null;
          world.contactPairsWith(tennisBall.collider, other => {
            if (!schoolStatics.has(other.handle)) return;
            world.contactPair(tennisBall.collider, other, manifold => {
              const contact = tennisContact(manifold.normal(), beforeTennis, after);
              // A floor contact at the same time as a wall is not a valid return.
              if (contact === 'ground' || !impact) impact = contact;
            });
          });
          tennis.impact(impact);
          catchReturn();
        }
        for (const prop of props.values()) {
          if (prop === held || prop === pushing?.prop || !prop.body || prop.parked) continue;
          const v = prop.body.linvel();
          const speed = Math.hypot(v.x, v.y, v.z);
          const lost = prop.speed - speed;
          // A flight ends on a hard hit, after seven seconds (of play or of the clock, so a slow
          // device does not stretch it), or once it has slowed to a crawl.
          if (awakened < 2 && prop !== held && prop.speed > 1.8 && lost > .35) {
            const impacted = new Set();
            for (const collider of prop.colliders) world.contactPairsWith(collider, other => {
              const entry = entryFromCollider.get(other.handle);
              if (entry && entry !== prop.entry && !entry.prop?.remoteOwner && (!entry.prop || entry.prop.parked)) impacted.add(entry);
            });
            for (const entry of impacted) {
              if (awakened >= 2) break;
              const touched = activate(entry);
              if (!touched) continue;
              force.copy(touched.body.translation()).sub(prop.body.translation()).setY(0);
              force.normalize().multiplyScalar(Math.min(lost * prop.mass * .32, touched.mass * .8));
              touched.body.applyImpulse(force, true);
              awakened++;
            }
          }
          if (prop.launch) {
            const reason = planeFlightEnd(prop.flight += timestep, now - prop.launchedAt, lost, speed);
            if (reason) finishPlane(prop, reason);
          }
          if (prop.speed > (prop.item ? 1.6 : 3) && lost > (prop.item ? .75 : 2.4) && now - impactAt > 90) {
            impactAt = now;
            const point = prop.body.translation();
            const thrown = now < prop.distractionUntil;
            prop.distractionUntil = 0;
            onImpact?.(Math.min(1, lost / 7), panFor(point), prop.item?.tone, point, prop.item?.sound, thrown);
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
        if (bin) {
          for (const prop of pocket) {
            if (!prop.body || prop.scoredBin || !prop.launched) continue;
            const at = prop.body.translation();
            if (Math.hypot(at.x - bin.x, at.z - bin.z) < .13 && at.y > bin.y + .06 && at.y < bin.y + .36 && prop.body.linvel().y < .2) {
              prop.scoredBin = true;
              onBin?.(++bins);
            }
          }
        }
        if (beforeBasket && crossedBasket(beforeBasket, ball.body.translation(), rim)) onBasket?.(++baskets);
        accumulator -= timestep;
      }
      for (const prop of props.values()) {
        if (prop === held && prop.item) continue;
        const {body, mesh} = prop;
        if (!body || prop.parked) continue;
        let position = body.translation();
        if (prop.item && prop !== held) {
          // An item beyond the loaded cells waits (disabled) until the floor under it exists.
          const open = loaded.has(cellKey(position.x, position.z));
          if (body.isEnabled() !== open) body.setEnabled(open);
        }
        if (prop.item && prop !== held && position.y < worldFloor - 2) {
          discard(prop);
          continue;
        }
        if (position.y < worldFloor - 2) {
          if (held === prop || pushing?.prop === prop) release();
          if (coasting?.prop === prop) cancelNetworkCoast(false);
          body.setTranslation(prop.home, true);
          body.setRotation({x: 0, y: 0, z: 0, w: 1}, true);
          body.setLinvel({x: 0, y: 0, z: 0}, true);
          body.setAngvel({x: 0, y: 0, z: 0}, true);
          position = body.translation();
        }
        const rotation = body.rotation();
        if (!prop.live && !prop.item) {
          const v = body.linvel();
          if (Math.hypot(v.x, v.y, v.z) > .25) liven(prop);
        }
        if (prop.entry) {
          const entry = prop.entry;
          const key = cellKey(position.x, position.z);
          setEntryCell(entry, key);
        }
        if (!prop.moved && !prop.item && (Math.hypot(position.x - prop.home.x, position.y - prop.home.y, position.z - prop.home.z) > .03 || Math.abs(rotation.w) < .998)) prop.moved = true;
        if (mesh.position.equals(position) && mesh.quaternion.dot(rotation) > .99999999) continue;
        mesh.position.copy(position);
        mesh.quaternion.copy(rotation);
        mesh.updateMatrixWorld(true);
        dirty = true;
      }
      // Bodies settle: once calm they sleep until a grab, a throw or a collision wakes them.
      for (const prop of props.values()) {
        if (prop === held || prop === pushing?.prop || !prop.body || prop.parked || prop.body.isSleeping()) continue;
        const v = prop.body.linvel(), a = prop.body.angvel();
        if (Math.hypot(v.x, v.y, v.z) < .06 && Math.hypot(a.x, a.y, a.z) < .12) {
          prop.calm += dt;
          if (prop.calm > (prop.item ? 1.2 : .6)) prop.body.sleep();
        } else prop.calm = 0;
      }
      showArc(now);
      if (loungeContact?.update(camera.position)) dirty = true;
      flushSources();
      if (dirty || !grounded) groundLoose();
      return dirty;
    },
    dispose() {
      stopDrawing();
      if (flashlight) {
        scene.remove(flashlight, flashlight.target);
        flashlight.dispose();
      }
      loungeContact?.dispose();
      cancelNetworkCoast(false);
      release();
      endRagdoll();
      for (const prop of [...pocket]) discard(prop);
      camera.remove(hand);
      for (const mesh of hand.children) { mesh.geometry.dispose(); mesh.material.dispose(); }
      for (const prop of [...props.values()]) disposeVisual(prop);
      for (const entry of entries) if (entry.prop) hide(entry, false);
      for (const [mesh, {original}] of sources) {
        if (mesh.geometry !== original) mesh.geometry.dispose();
        mesh.geometry = original;
      }
      for (const geometry of collisionOf.values()) geometry.dispose();
      for (const {line} of strokes) { scene.remove(line); line.geometry.dispose(); }
      for (const material of new Set(fixtures.map(fixture => fixture.material))) material.dispose();
      for (const fixture of fixtures) {
        scene.remove(fixture);
        fixture.geometry.dispose();
      }
      if (!rim) rimMaterial.dispose();
      chalk.dispose();
      ballMaterial.dispose();
      looseShadows.dispose();
      world.free();
    }
  };
}
