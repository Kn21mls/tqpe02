// Opt-in RC07 Solo visual sectors. Never replace or remove the authoritative
// mesh, its bounds tree, or any gameplay entry. Only the renderer's sibling
// receives a new geometry. This module is loaded solely by explicit opt-in.
import {Box3, Frustum, Matrix4} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {partBytes} from './rc07-transfer.js';

// A visual group is not an entity. Pin the *whole* mapping, including the
// receiver table, to prevent an old or cross-release split touching a door.
export const geometryIndexHash = 'a970e53a66f21a8af38d0ceaa977afd3be7f6e70541c87bd7f083f4c6158ddde';
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const positive = n => Number.isSafeInteger(n) && n > 0;
export const maxDecodedSectorBytes = 3_600_000;
export const defaultResidencyBytes = 4_500_000;
const activeRadius = 9, leaveRadius = 12, floorReach = 3.1;
const rearReserve = 5.25, leaveGraceMs = 2200;
const positiveFinite = n => Number.isFinite(n) && n >= 0;
const slot = t => t.mesh + ':' + t.primitive;
function check(ok) {
  if (!ok) throw Error('Invalid RC07 visual geometry manifest or binding');
}

export function validateGeometryIndex(index, map, manifest) {
  check(index?.schemaVersion === 2 && index.geometrySha256 === map.geometry.sha256 &&
    index.mapVersion === map.version && index.parentCoreSha256 === manifest.core.sha256);
  const folder = 'maps/stream-' + map.geometry.sha256.slice(0,16) + '/geo-';
  function asset(item, kind) {
    check(hash(item?.sha256) && positive(item.bytes) && item.bytes <= map.geometry.bytes &&
      item.url === folder + kind + '-' + item.sha256.slice(0,24) + '.glb');
  }
  const {core, proxy, zones} = index;
  asset(core,'core');
  asset(proxy,'proxy');
  check(Array.isArray(core.parts) && core.parts.length === Math.ceil(core.bytes / partBytes));
  for (const [i,part] of core.parts.entries()) {
    check(hash(part?.sha256) && part.url === core.url + '.part' + i &&
      part.bytes === Math.min(partBytes,core.bytes - i * partBytes));
  }
  check(Array.isArray(zones) && zones.length > 0 && zones.length <= 64);
  const ids = new Set(), files = new Set(), slots = new Map();
  let bytes = core.bytes + proxy.bytes;
  for (const zone of zones) {
    asset(zone,'zone');
    check(zone.bytes <= partBytes && positive(zone.residentBytes) && zone.residentBytes <= maxDecodedSectorBytes);
    check(typeof zone.id === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(zone.id) &&
      !ids.has(zone.id) && !files.has(zone.url));
    ids.add(zone.id);
    files.add(zone.url);
    bytes += zone.bytes;
    const b = zone.bounds;
    check(Array.isArray(b) && b.length === 6 && b.every(Number.isFinite) &&
      b[0] <= b[3] && b[1] <= b[4] && b[2] <= b[5]);
    check(Array.isArray(zone.targets) && zone.targets.length > 0 && zone.targets.length <= 16);
    const localSlots = new Set();
    for (const target of zone.targets) {
      const key = target ? slot(target) : '';
      check([target?.mesh,target?.primitive,target?.material].every(n => Number.isSafeInteger(n) && n >= 0) &&
        !localSlots.has(key) && (!slots.has(key) || slots.get(key) === target.material));
      localSlots.add(key);
      slots.set(key, target.material);
    }
  }
  check(bytes <= map.geometry.bytes * 1.5);
  return index;
}

// This is a tiny, self-contained GLB of static attributes, not a scene import.
// Do not run map repairs, material initializers or spawn registration again.
export async function decodeVisual(bytes, count) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(parser => {
    const data = parser.json;
    check(!data.images?.length && !data.textures?.length && !data.animations?.length &&
      !data.skins?.length && !data.cameras?.length && data.buffers?.every(b => b.uri === undefined));
    return {name:'StaticRC07Geometry'};
  });
  const gltf = await loader.parseAsync(bytes, '');
  const geometry = [];
  gltf.scene.updateMatrixWorld(true);
  try {
    gltf.scene.traverse(mesh => {
      if (!mesh.isMesh) return;
      check(!mesh.isSkinnedMesh && !mesh.isInstancedMesh &&
        mesh.matrixWorld.elements.every((v,i) => v === +(i % 5 === 0)));
      const g = mesh.geometry, {position, normal} = g.attributes;
      check(g.index?.count > 0 && g.index.count % 3 === 0 && position?.itemSize === 3 &&
        normal?.itemSize === 3 && normal.count === position.count && position.count > 0 &&
        position.count <= 200_000 && g.index.count <= 600_000 &&
        Object.keys(g.attributes).length === 2);
      geometry.push(g);
    });
    check(geometry.length === count && new Set(geometry).size === count);
    return geometry;
  } catch (err) {
    const owned = new Set();
    gltf.scene.traverse(mesh => { if (mesh.isMesh) owned.add(mesh.geometry); });
    for (const g of owned) g.dispose();
    throw err;
  } finally {
    // Model materials only exist for parsing. Detail objects deliberately
    // borrow the matching live receiver material, never these placeholders.
    const placeholders = new Set();
    gltf.scene.traverse(mesh => { if (mesh.isMesh) placeholders.add(mesh.material); });
    for (const material of placeholders) material.dispose();
  }
}

export function decodedGeometryBytes(geometry) {
  const arrays = new Set();
  let bytes = 0;
  for (const g of geometry) for (const attr of [g.index, ...Object.values(g.attributes)]) {
    const array = attr.isInterleavedBufferAttribute ? attr.data.array : attr.array;
    if (arrays.has(array.buffer)) continue;
    arrays.add(array.buffer);
    bytes += array.buffer.byteLength;
  }
  return bytes;
}

function distance2(b, x, y, z) {
  const dx = Math.max(0,b[0]-x,x-b[3]), dy = Math.max(0,b[1]-y,y-b[4]), dz = Math.max(0,b[2]-z,z-b[5]);
  return dx*dx + dy*dy + dz*dz;
}

function record(name, id, meshes = []) {
  const key = 'nis-geometry:' + name + (id ? ':' + id : '');
  // Bounded instrumentation: never append a permanent trace per visit.
  performance.clearMarks(key);
  performance.mark(key, {detail:{meshes:meshes.length,
    triangles:meshes.reduce((sum,g) => sum + g.index.count / 3,0)}});
}

export function visualResidency(zones, proxies, {load, invalidate, camera, network = globalThis.window, mark = record,
    memoryBytes = defaultResidencyBytes, maxSectors = 6, onError = console.warn}) {
  check(positive(memoryBytes) && positive(maxSectors));
  const entries = zones.map(zone => ({zone, bindings:[], resident:null, rawBytes:0, rank:Infinity,
    priority:Infinity, box:camera ? new Box3().setFromArray(zone.bounds) : null,
    deferredAt:null, farSince:null, retryAt:0, failures:0}));
  const view = camera ? new Frustum() : null, clip = camera ? new Matrix4() : null;
  const hidden = new Set();
  let active = false, disposed = false, job, residentBytes = 0, residentCount = 0, clock = 0;
  function bind(gltf) {
    check(!disposed && !hidden.size);
    const sources = new Map();
    const wanted = new Set(zones.flatMap(z => z.targets.map(slot)));
    gltf.scene.traverse(mesh => {
      if (!mesh.isMesh) return;
      const ref = gltf.parser.associations.get(mesh);
      const key = ref?.meshes + ':' + ref?.primitives;
      if (!wanted.has(key)) return;
      check(!sources.has(key) && mesh.parent && mesh.visible && !mesh.isInstancedMesh &&
        !mesh.isSkinnedMesh && !mesh.children.length && !Array.isArray(mesh.material) &&
        !mesh.material.transparent && mesh.material.depthWrite && !mesh.material.alphaTest &&
        !Object.values(mesh.material).some(value => value?.isTexture) && mesh.geometry.boundsTree &&
        mesh.matrixAutoUpdate === false && mesh.matrixWorld.elements.every((v,i) => v === +(i % 5 === 0)) &&
        Object.keys(mesh.geometry.attributes).every(name => name === 'position' || name === 'normal'));
      sources.set(key,mesh);
    });
    let index = 0;
    for (const entry of entries) {
      for (const target of entry.zone.targets) {
        const source = sources.get(slot(target));
        check(source && gltf.parser.associations.get(source.material)?.materials === target.material);
        const proxy = proxies[index++];
        check(proxy && source.geometry !== proxy);
        const display = source.clone(false);
        display.geometry = proxy;
        display.userData = {};
        display.name = 'visual:' + entry.zone.id + ':' + slot(target);
        entry.bindings.push({source,display,proxy});
      }
    }
    check(index === proxies.length);
    // Commit only after validating every receiver. The raycaster still sees
    // the same source object in the pre-existing collision array, even when
    // its draw is suppressed. Shared materials stay owned by the map.
    for (const {bindings} of entries) for (const {source,display} of bindings) {
      hidden.add(source);
      source.visible = false;
      source.parent.add(display);
      display.updateMatrixWorld(true);
    }
    mark('proxy',null,proxies);
  }
  function evict(entry) {
    if (!entry.resident) return;
    for (const {display,proxy} of entry.bindings) display.geometry = proxy;
    for (const g of entry.resident) g.dispose();
    mark('evict',entry.zone.id,entry.resident);
    entry.resident = null;
    residentCount--;
    residentBytes -= entry.rawBytes;
    entry.rawBytes = 0;
    entry.farSince = null;
    invalidate();
  }
  function suspend() {
    job?.controller.abort();
  }
  function reconnect() {
    // Re-arm only. A hidden tab, pause, or inactive mode must not start IO.
    for (const entry of entries) if (entry.failures) entry.retryAt = entry.failures = 0;
  }
  function stop() {
    active = false;
    network?.removeEventListener('online', reconnect);
    suspend();
    for (const entry of entries) evict(entry);
  }
  // Separated CPU-side position/BVH collision is immutable. The limit
  // accounts for unique uploaded index/attribute backing buffers; it is a
  // payload upper bound, not the browser’s total memory or driver estimate.
  function evictions(entry, bytes) {
    if (bytes > memoryBytes) return null;
    if (residentCount < maxSectors && residentBytes + bytes <= memoryBytes) return [];
    const worse = entries.filter(e => e.resident && e.rank > entry.rank + 4)
      .sort((a,b) => b.rank - a.rank);
    const victims = [];
    let remaining = residentBytes, count = residentCount;
    for (const other of worse) {
      victims.push(other);
      remaining -= other.rawBytes;
      count--;
      if (count < maxSectors && remaining + bytes <= memoryBytes) return victims;
    }
    return null;
  }

  async function request(entry, controller) {
    let detail;
    try {
      detail = await load(entry.zone,controller.signal);
      if (controller.signal.aborted || !active || disposed) return;
      check(detail.length === entry.bindings.length && new Set(detail).size === detail.length);
      const rawBytes = decodedGeometryBytes(detail);
      check(rawBytes <= entry.zone.residentBytes);
      const victims = evictions(entry, rawBytes);
      if (!victims) return;
      victims.forEach(evict);
      for (const [i,{display}] of entry.bindings.entries()) display.geometry = detail[i];
      entry.resident = detail;
      entry.rawBytes = rawBytes;
      residentBytes += rawBytes;
      residentCount++;
      detail = null;
      entry.failures = 0;
      entry.farSince = null;
      mark('attach',entry.zone.id,entry.resident);
      invalidate();
    } catch (error) {
      if (!controller.signal.aborted) {
        // Keep the proxy visible during backoff. A second job may recover
        // while near; stop after two failed jobs until re-entry or reconnect.
        entry.retryAt = ++entry.failures < 2 ? clock + 12_000 : Infinity;
        mark('failed',entry.zone.id);
        onError('Keeping visual proxy for ' + entry.zone.id, error);
      }
    } finally {
      if (detail) for (const g of new Set(detail)) g.dispose();
      if (job?.controller === controller) job = null;
    }
  }
  function tick(time, point, velocity, eligible, frameMs = 0) {
    clock = time;
    if (!active || !eligible) { suspend(); return; }
    const {x,y,z} = point, vx = velocity?.x ?? 0, vz = velocity?.z ?? velocity?.y ?? 0;
    if (![x,y,z,vx,vz].every(Number.isFinite) || !positiveFinite(time)) return;
    const lookAhead = Math.min(1.2,3/(Math.hypot(vx,vz) || 1));
    const nearby = [];
    let viewReady = false;
    for (const entry of entries) {
      const b = entry.zone.bounds;
      // Separate floors even when they share x/z. No speculative fetch from an
      // upstairs camera angle or through a misleading open atrium sightline.
      const vertical = Math.max(0,b[1]-y,y-b[4]);
      const here = distance2(b,x,y,z), ahead = distance2(b,x+vx*lookAhead,y,z+vz*lookAhead);
      const distance = Math.min(here,ahead);
      entry.rank = Math.min(here,ahead + 1) + vertical*vertical*4;
      if (vertical > floorReach || distance > leaveRadius**2) {
        entry.deferredAt = null;
        if (job?.entry === entry) suspend();
        if (entry.resident || entry.retryAt === Infinity) {
          entry.farSince ??= time;
          if (time-entry.farSince >= leaveGraceMs) {
            evict(entry);
            entry.retryAt = entry.failures = 0;
            entry.farSince = null;
          }
        }
        continue;
      }
      entry.farSince = null;
      if (entry.resident || time < entry.retryAt || distance > activeRadius**2) continue;
      // Camera priority affects requests only. Keep eviction stable on a turn,
      // and retain close or approaching detail even when walking backwards.
      entry.priority = entry.rank;
      if (view) {
        if (!viewReady) {
          view.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
          viewReady = true;
        }
        if (!view.intersectsBox(entry.box)) {
          if (here > rearReserve**2 && ahead + 1 >= here) {
            entry.deferredAt = null;
            continue;
          }
          entry.priority += 4;
        }
      }
      entry.deferredAt ??= time;
      if (frameMs > 42 && here > 3**2 && time-entry.deferredAt < 450) continue;
      nearby.push(entry);
    }
    if (!job && nearby.length) {
      nearby.sort((a,b)=>a.priority-b.priority);
      const entry = nearby.find(e=>evictions(e,e.zone.residentBytes));
      if (entry) {
        const controller = new AbortController();
        job = {entry,controller};
        return request(entry,controller);
      }
    }
  }
  return {
    bind, tick, suspend, stop, busy:() => !!job,
    stats:() => ({residentBytes,residentCount,inFlight:job?.entry.zone.id ?? null,
      sectors:entries.length,native:entries.filter(e=>e.resident).map(e=>e.zone.id)}),
    start() {
      check(!disposed && hidden.size);
      for (const e of entries) {
        e.retryAt = e.failures = 0;
        e.deferredAt = e.farSince = null;
      }
      network?.addEventListener('online', reconnect);
      active = true;
    },
    dispose() {
      if (disposed) return;
      stop();
      disposed = true;
      for (const {bindings} of entries) {
        for (const {display} of bindings) display.removeFromParent();
        bindings.length = 0;
      }
      for (const source of hidden) source.visible = true;
      hidden.clear();
      for (const proxy of proxies) proxy.dispose();
    },
  };
}

export async function openGeometryPilot(io, {renderer, camera, invalidate, nextUpload}) {
  const {map,manifest,signal,report,request,verify,readAsset,readCore} = io;
  const url = 'maps/geometry-v2-' + map.geometry.sha256.slice(0,16) + '.json';
  const index = await request(url,signal,{cache:'no-cache'}, async response => {
    if (!response.ok) throw Error('Geometry index unavailable: ' + response.status);
    const bytes = await response.arrayBuffer();
    check(bytes.byteLength <= 128_000);
    await verify(bytes,geometryIndexHash);
    return validateGeometryIndex(JSON.parse(new TextDecoder().decode(bytes)),map,manifest);
  });
  // Avoid speculative second cores. A missing or stale proxy rolls back
  // before starting the collision transfer, never after scene publication.
  const preview = await readAsset(index.proxy,signal,'high');
  const proxies = await decodeVisual(preview.buffer,index.zones.reduce((n,z) => n + z.targets.length,0));
  let core;
  try {
    core = await readCore(index.core,signal,report);
    signal.throwIfAborted();
  } catch (error) {
    for (const proxy of proxies) proxy.dispose();
    throw error;
  }
  const controller = visualResidency(index.zones,proxies,{camera,invalidate,
    async load(zone,job) {
      const bytes = await readAsset(zone,job,'low');
      await nextUpload(job);
      job.throwIfAborted();
      if (renderer.getContext().isContextLost()) throw Error('WebGL context lost');
      return decodeVisual(bytes.buffer,zone.targets.length);
    }
  });
  return {core,controller};
}
