// RC07 Solo visual-detail pilot. Never replace or remove the authoritative
// mesh, its bounds tree, or any gameplay entry. Only the renderer's sibling
// receives a new geometry. This module is loaded solely by explicit opt-in.
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {partBytes} from './rc07-transfer.js';

// A visual group is not an entity. Pin the *whole* mapping, including the
// receiver table, to prevent an old or cross-release split touching a door.
export const geometryIndexHash = 'e88145053070724a6280554108f3d489d192fe54f6881399c1b32f58f6cee95d';
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const positive = n => Number.isSafeInteger(n) && n > 0;
const slot = t => t.mesh + ':' + t.primitive;
function check(ok) {
  if (!ok) throw Error('Invalid RC07 visual geometry manifest or binding');
}

export function validateGeometryIndex(index, map, manifest) {
  check(index?.schemaVersion === 1 && index.geometrySha256 === map.geometry.sha256 &&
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
  check(Array.isArray(zones) && zones.length > 0 && zones.length <= 32);
  const ids = new Set(), files = new Set(), slots = new Set();
  let bytes = core.bytes + proxy.bytes;
  for (const zone of zones) {
    asset(zone,'zone');
    check(zone.bytes <= partBytes);
    check(typeof zone.id === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(zone.id) &&
      !ids.has(zone.id) && !files.has(zone.url));
    ids.add(zone.id);
    files.add(zone.url);
    bytes += zone.bytes;
    const b = zone.bounds;
    check(Array.isArray(b) && b.length === 6 && b.every(Number.isFinite) &&
      b[0] <= b[3] && b[1] <= b[4] && b[2] <= b[5]);
    check(Array.isArray(zone.targets) && zone.targets.length > 0 && zone.targets.length <= 16);
    for (const target of zone.targets) {
      check([target?.mesh,target?.primitive,target?.material].every(n => Number.isSafeInteger(n) && n >= 0) &&
        !slots.has(slot(target)));
      slots.add(slot(target));
    }
  }
  for (const {id, neighbors} of zones) check(Array.isArray(neighbors) &&
    new Set(neighbors).size === neighbors.length && neighbors.every(n => n !== id && ids.has(n)));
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

export function visualResidency(zones, proxies, {load, invalidate, mark = record}) {
  const entries = zones.map(zone => ({zone, bindings:[], resident:null, farSince:null, retryAt:0, failures:0}));
  const hidden = new Set();
  let active = false, disposed = false, job;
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
        !mesh.material.transparent && !Object.values(mesh.material).some(value => value?.isTexture) &&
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
    entry.farSince = null;
    invalidate();
  }
  function suspend() {
    job?.controller.abort();
  }
  function stop() {
    active = false;
    suspend();
    for (const entry of entries) evict(entry);
  }
  async function request(entry, controller, time) {
    let detail;
    try {
      detail = await load(entry.zone,controller.signal);
      if (controller.signal.aborted || !active || disposed) return;
      check(detail.length === entry.bindings.length);
      for (const [i,{display}] of entry.bindings.entries()) display.geometry = detail[i];
      entry.resident = detail;
      detail = null;
      entry.failures = 0;
      entry.farSince = null;
      mark('attach',entry.zone.id,entry.resident);
      invalidate();
    } catch (error) {
      if (!controller.signal.aborted) {
        // readAsset already performed its bounded transport retries. Keep
        // the real silhouette, wait before retrying, and stop after two jobs.
        entry.retryAt = ++entry.failures < 2 ? time + 15_000 : Infinity;
        mark('failed',entry.zone.id);
        console.warn('Keeping visual proxy for ' + entry.zone.id, error);
      }
    } finally {
      if (detail) for (const g of detail) g.dispose();
      if (job?.controller === controller) job = null;
    }
  }
  function tick(time, point, velocity, eligible, frameMs = 0) {
    if (!active || !eligible) { suspend(); return; }
    const {x,y,z} = point, vx = velocity.x, vz = velocity.z ?? velocity.y;
    const lookAhead = Math.min(1.2,3/(Math.hypot(vx,vz) || 1));
    let candidate, best = Infinity;
    for (const entry of entries) {
      const b = entry.zone.bounds;
      const here = distance2(b,x,y,z), ahead = distance2(b,x+vx*lookAhead,y,z+vz*lookAhead);
      const distance = Math.min(here,ahead);
      // The pilot has only small, disjoint receiver groups. No gameplay gate:
      // permanent collision and native-derived silhouettes cover every gap.
      if (distance > 10 ** 2) {
        entry.deferredAt = null;
        if (job?.entry === entry) suspend();
        if (entry.resident) {
          entry.farSince ??= time;
          if (time - entry.farSince >= 2000) evict(entry);
        }
        continue;
      }
      entry.farSince = null;
      if (entry.resident || time < entry.retryAt || distance > 8 ** 2) continue;
      // Give the next responsive frame first chance to schedule this load.
      // A permanently slow GPU must not starve nearby visual detail.
      entry.deferredAt ??= time;
      if (frameMs > 42 && here > 3 ** 2 && time - entry.deferredAt < 450) continue;
      const rank = Math.min(here,ahead + 1);
      if (rank < best) { best = rank; candidate = entry; }
    }
    if (candidate && !job) {
      const controller = new AbortController();
      job = {entry:candidate,controller};
      return request(candidate,controller,time);
    }
  }
  return {
    bind, tick, suspend, stop, busy:() => !!job,
    start() {
      check(!disposed && hidden.size);
      for (const e of entries) e.retryAt = e.failures = 0;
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

export async function openGeometryPilot(io, {renderer, invalidate, nextUpload}) {
  const {map,manifest,signal,report,request,verify,readAsset,readCore} = io;
  const url = 'maps/geometry-v1-' + map.geometry.sha256.slice(0,16) + '.json';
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
  const controller = visualResidency(index.zones,proxies,{invalidate,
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
