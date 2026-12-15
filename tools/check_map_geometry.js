import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {Mesh, Raycaster, Vector3} from 'three';
import {computeBoundsTree, acceleratedRaycast} from 'three-mesh-bvh';
import {buildSchoolHuntArena, createArenaRaycast} from '../hunt-arena.js';
import {installDoors} from '../doors.js';
import {createPropHitOwners} from '../prop-hit-owner.js';
import {repairRC07Fixtures} from '../rc07-fixtures.js';
import {restoreOralHall} from '../oral-hall.js';
import {recessLk3Entrance} from '../lk3-recess.js';
import {closeNetworkRoomDoors} from '../rc07-network-map.js';

// Parse the same packed geometry as the game. Materials keep their names for
// door detection, while texture decoding is unnecessary for a raycast.
export function readPackedMapJSON(bytes) {
  if (bytes.length < 20 || bytes.toString('ascii', 0, 4) !== 'glTF'
    || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(16) !== 0x4e4f534a) {
    throw new Error('Expected a binary glTF map');
  }
  const oldLength = bytes.readUInt32LE(12);
  if (oldLength > bytes.length - 20) throw new Error('Truncated binary glTF metadata');
  return JSON.parse(bytes.toString('utf8', 20, 20 + oldLength));
}

function withoutTextures(bytes) {
  const gltf = readPackedMapJSON(bytes);
  const oldLength = bytes.readUInt32LE(12);
  delete gltf.images;
  delete gltf.textures;
  delete gltf.samplers;
  gltf.extensionsRequired = gltf.extensionsRequired?.filter(name => name !== 'EXT_texture_webp');
  gltf.materials = gltf.materials?.map(({name, doubleSided}) => ({name, doubleSided}));
  const content = Buffer.from(JSON.stringify(gltf));
  const length = Math.ceil(content.length / 4) * 4;
  const json = Buffer.alloc(length, 0x20);
  content.copy(json);
  const header = Buffer.from(bytes.subarray(0, 20));
  header.writeUInt32LE(bytes.length - oldLength + length, 8);
  header.writeUInt32LE(length, 12);
  return Buffer.concat([header, json, bytes.subarray(20 + oldLength)]);
}

export async function loadMapScene(bytes) {
  const packed = withoutTextures(bytes);
  const {scene} = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(
    packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength), ''
  );
  return scene;
}

export async function loadMapCollision(bytes, doorOptions) {
  const scene = await loadMapScene(bytes);
  // Mirror tour.js's network collision preparation. The local-only stair
  // repair is deliberately omitted for both network clients and the server.
  if (doorOptions?.rc07) {
    repairRC07Fixtures(scene);
    restoreOralHall(scene);
  }
  const doors = installDoors(scene, doorOptions);
  if (doorOptions?.rc07) {
    if (!recessLk3Entrance(scene, doors)) throw Error('Missing RC07 atrium collision patch');
    closeNetworkRoomDoors(doors);
  }
  scene.updateMatrixWorld(true);
  const meshes = [], sourceMeshes = [], packedSources = new WeakMap();
  scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    sourceMeshes.push(mesh);
    mesh.geometry.boundsTree ??= computeBoundsTree.call(mesh.geometry);
    // The browser raycasts every glTF instance at its world transform. The
    // offline checker needs the same static parts for raycasts and export.
    if (mesh.isInstancedMesh) {
      for (let i = 0; i < mesh.count; i++) {
        const part = new Mesh(mesh.geometry, mesh.material);
        mesh.getMatrixAt(i, part.matrixWorld);
        part.matrixWorld.premultiply(mesh.matrixWorld);
        part.raycast = acceleratedRaycast;
        packedSources.set(part, {mesh, instance: i});
        meshes.push(part);
      }
    } else {
      mesh.raycast = acceleratedRaycast;
      meshes.push(mesh);
    }
  });

  const ray = new Raycaster();
  let ownerForHit;
  function hit(origin, heading, distance, ignorePropId = null) {
    ray.set(origin, heading);
    ray.far = distance;
    ray.firstHitOnly = true;
    const first = ray.intersectObjects(meshes, false)[0];
    if (!ignorePropId || !first?.face) return first;
    ownerForHit ??= createPropHitOwners(sourceMeshes);
    function owned(contact) {
      if (!contact.face) return false;
      const {a,b,c} = contact.face;
      const instance = packedSources.get(contact.object);
      return ownerForHit(instance?.mesh ?? contact.object, a,b,c,instance?.instance) === ignorePropId;
    }
    if (!owned(first)) return first;
    // Only follow through exact claimed faces; take the next real wall,
    // leaf, unrelated object, or ambiguous triangle even on the same mesh.
    ray.firstHitOnly = false;
    return ray.intersectObjects(meshes, false).find(contact => !owned(contact));
  }

  return {hit, doors, meshes, sourceMeshes, packedSources};
}

export async function checkSpawnGeometry(bytes, spawns, defaultSpawnId, reviewEntry) {
  const {hit, meshes} = await loadMapCollision(bytes);
  buildSchoolHuntArena({spawns, defaultSpawnId}, createArenaRaycast(meshes));
  const down = new Vector3(0, -1, 0);
  const up = new Vector3(0, 1, 0);
  const position = new Vector3();
  const floorPoint = new Vector3();
  const direction = new Vector3();
  for (const spawn of reviewEntry ? [...spawns, reviewEntry] : spawns) {
    const floor = hit(position.fromArray(spawn.position), down, 2.5);
    if (!floor) throw new Error('No floor within 2.5 m below spawn: ' + spawn.id);
    floorPoint.copy(floor.point);
    position.copy(floorPoint).y += 0.08;
    if (hit(position, up, 1.58)) throw new Error('Low clearance at spawn: ' + spawn.id);
    for (const height of [0.38, 1.52]) {
      position.copy(floorPoint).y += height;
      for (let angle = 0; angle < 8; angle++) {
        direction.set(Math.cos(angle * Math.PI / 4), 0, Math.sin(angle * Math.PI / 4));
        if (hit(position, direction, 0.175)) throw new Error('Spawn overlaps nearby geometry: ' + spawn.id);
      }
    }
  }
}
