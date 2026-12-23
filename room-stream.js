// The authoritative school is always present. The explicit Solo geometry
// pilot can additionally stream visual detail, never collision or entities.
import {Frustum, Group, Matrix4, Source} from 'three';
import {createStreamingPlan} from './streaming-plan.js';
import {createDetailBudget} from './streaming-budget.js';

const mark = stage => performance.mark('nis-stream:' + stage);
function cancelled(signal) {
  if (signal.aborted) throw new DOMException('Cancelled map load', 'AbortError');
}

// Yield after a GPU batch; don't strand a cancellation in a hidden tab.
function nextUpload(signal) {
  cancelled(signal);
  return new Promise(resolve => {
    const frame = requestAnimationFrame(() => setTimeout(finish, 0));
    const timer = setTimeout(finish, 150);
    function finish() {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      signal.removeEventListener('abort', finish);
      resolve();
    }
    signal.addEventListener('abort', finish, {once:true});
  });
}

// Pre-link a few visible variants per collision work slice. Compile against
// the exact scene lights and output target, not a screen-space approximation.
// No draw, material replacement or compileAsync polling on Safari/Metal.
function warmup(model, camera, spawn, compile, signal) {
  const view = camera.clone();
  const [x,y,z] = spawn.direction;
  view.position.fromArray(spawn.position);
  view.rotation.set(Math.asin(y), Math.atan2(-x,-z), 0, 'YXZ');
  view.updateMatrixWorld(true);
  const frustum = new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse));
  const seen = new Set(), queue = [], batch = new Group();
  model.traverseVisible(mesh => {
    if (!mesh.isMesh || !mesh.material || seen.has(mesh.material) || !frustum.intersectsObject(mesh)) return;
    seen.add(mesh.material);
    queue.push(mesh);
  });
  let index = 0;
  return async () => {
    cancelled(signal);
    if (index < queue.length) {
      if (!index) mark('shaders');
      // Borrow references for traversal only. Never reparent a map object.
      batch.children = queue.slice(index, index + 6);
      index += batch.children.length;
      compile(batch, view);
      batch.children.length = 0;
    }
    await nextUpload(signal);
    cancelled(signal);
  };
}

// Fetch each baked input once. Hash those same bytes (including the compressed
// irradiance field) before handing the scene to the player; a stale lightmap
// during a release rollover must not silently bind to a different map.
export function createStreamLighting(signal) {
  const proofs = new Map();
  async function read(url) {
    const response = await fetch(url, {signal, redirect:'error'});
    if (!response.ok) throw Error('School lighting unavailable: ' + url);
    const data = await response.arrayBuffer();
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    const sha256 = Array.from(digest, byte => byte.toString(16).padStart(2,'0')).join('');
    proofs.set(url, {sha256, bytes:data.byteLength});
    return data;
  }
  return {
    request: async url => new Response(await read(url)),
    metadata: async url => JSON.parse(new TextDecoder().decode(await read(url))),
    async texture(url,loader) {
      const blob = new Blob([await read(url)], {type:'image/png'});
      const src = URL.createObjectURL(blob);
      try { return await loader.loadAsync(src); }
      finally { URL.revokeObjectURL(src); }
    },
    validate(assets) {
      for (const {url,sha256,bytes} of assets) {
        const proof = proofs.get(url);
        if (proof?.sha256 !== sha256 || proof?.bytes !== bytes) throw Error('School lighting mismatch: ' + url);
      }
    },
  };
}

async function decode(chunk, bytes, signal) {
  cancelled(signal);
  const url = URL.createObjectURL(new Blob([bytes], {type:chunk.mimeType}));
  const image = new Image();
  // As for rc07.readGeometry, use img, not fetch(blob:) under connect-src 'self'.
  const abort = () => image.removeAttribute('src');
  const timer = setTimeout(abort, 15000);
  signal.addEventListener('abort', abort, {once:true});
  try {
    image.src = url;
    await image.decode();
    cancelled(signal);
    if (image.naturalWidth !== chunk.preview.sourceWidth || image.naturalHeight !== chunk.preview.sourceHeight) {
      throw Error('School detail dimensions do not match release');
    }
    return image;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    URL.revokeObjectURL(url);
  }
}

// Resolve real material slots, including KHR_texture_transform clones. The
// renderer allocates immutable storage, so never resize an uploaded Source.
export function bindStreamTextures(gltf, chunks) {
  const targets = new Map();
  for (const chunk of chunks) for (const index of chunk.images) targets.set(index, new Map());
  const seen = new Set();
  gltf.scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (seen.has(material)) continue;
      seen.add(material);
      for (const [key,texture] of Object.entries(material)) {
        if (!texture?.isTexture) continue;
        const ref = gltf.parser.associations.get(texture);
        const group = targets.get(gltf.parser.json.textures[ref?.textures]?.source);
        if (!group) continue;
        if (!group.has(texture)) group.set(texture, []);
        group.get(texture).push({material,key});
      }
    }
  });
  for (const [index,group] of targets) if (!group.size) throw Error('Missing school texture receiver: ' + index);
  return targets;
}

export function replaceStreamTextures(targets, chunk, image, upload) {
  const updates = [], source = new Source(image);
  try {
    for (const index of chunk.images) {
      for (const [original, slots] of targets.get(index)) {
        // clone preserves sampler, UV channel, transform, flipY and colour space.
        const texture = original.clone();
        texture.source = source;
        texture.needsUpdate = true;
        updates.push({original, slots, texture});
      }
    }
    for (const {texture} of updates) upload(texture);
  } catch (error) {
    for (const {texture} of updates) texture.dispose();
    throw error;
  }
  for (const {original,slots,texture} of updates) {
    for (const {material,key} of slots) if (material[key] === original) material[key] = texture;
  }
  for (const {original} of updates) original.dispose();
  for (const index of chunk.images) targets.get(index).clear();
}

// `core` hands over a school that school-start.js has already joined and verified.
export async function loadRoomStream({map, spawn, report, parse, renderer, camera, signal, invalidate, geometryPilot = false, deferDetail = false, core}) {
  let plan, geometry;
  try {
    const prepareGeometry = core ? async () => core : geometryPilot ? async io => {
      const {openGeometryPilot} = await import('./geometry-stream.js');
      const result = await openGeometryPilot(io, {renderer, camera, invalidate, nextUpload});
      geometry = result.controller;
      return result.core;
    } : undefined;
    plan = await createStreamingPlan(map, spawn, {signal,report,prepareGeometry, concurrency: deferDetail ? 6 : 3});
  } catch (error) {
    if (error.code === 'STREAM_UNAVAILABLE') return null; // 404 before any core bytes only
    throw error;
  }
  const stop = () => plan.stop();
  signal.addEventListener('abort', stop, {once:true});
  try {
    cancelled(signal);
    mark('core');
    const decoded = parse(plan.core);
    plan.core = null;
    const bindings = decoded.then(gltf => {
      cancelled(signal);
      mark('decoded');
      return bindStreamTextures(gltf, plan.manifest.chunks);
    });
    let prepared = false;
    const priority = new Set();
    const limited = () => new DOMException('Texture upgrade deferred for movement', 'AbortError');
    async function apply(chunk, bytes, job, background = false) {
      if (background && !budget.mayUpload()) throw limited();
      const targets = await bindings;
      const image = await decode(chunk, bytes, job);
      if (prepared) await nextUpload(job);
      cancelled(job);
      if (background && !budget.mayUpload()) throw limited();
      if (renderer.getContext().isContextLost()) throw Error('WebGL context lost');
      replaceStreamTextures(targets, chunk, image, texture => {
        if (prepared) renderer.initTexture(texture);
        else priority.add(texture);
      });
      if (prepared) invalidate();
    }
    const budget = createDetailBudget((point, velocity) =>
      plan.replenish((...args) => apply(...args, true), point, velocity,
        error => console.warn('Retaining authored preview mip', error)).then(applied => {
          if (applied && !plan.pending()) mark('settled');
        }), stop);
    const suspend = () => { budget.suspend(); geometry?.suspend(); };
    const visibility = () => { if (document.hidden) suspend(); };
    const stopDetail = () => {
      geometry?.stop();
      budget.stop();
      stop(); // A re-entry preload may also be in flight.
      document.removeEventListener('visibilitychange', visibility);
    };
    // Start high-resolution requests while the packed geometry decodes.
    const zone = deferDetail ? Promise.resolve() : plan.preload(apply, spawn);
    zone.catch(() => {}); // awaited after BVH work, do not drop early failures
    const [gltf] = await Promise.all([decoded, bindings]);
    return {
      gltf,
      lighting:plan.manifest.lighting,
      warmup(camera, compile) {
        return warmup(gltf.scene, camera, map.spawns.find(s => s.id === spawn), compile, signal);
      },
      async finish(bake,field) {
        await zone;
        cancelled(signal);
        mark('zone');
        if (!field || renderer.getContext().isContextLost()) throw Error('School lighting unavailable');
        // Atomic render-only binding, after collision has been sealed and
        // before issuing any GPU texture work. Source, BVH and IDs stay.
        geometry?.bind(gltf);
        // All lighting and authored finishes stay full resolution. Bound preview
        // mips are uploaded on demand by Three when first in the frustum.
        const textures = new Set([field,bake.light1,bake.light2,bake.light3,bake.panelAtlas,bake.panelPool]);
        for (const tile of Object.values(bake.albedo)) textures.add(tile.map);
        const previews = new Set();
        for (const group of (await bindings).values()) for (const texture of group.keys()) previews.add(texture);
        if (!deferDetail) gltf.scene.traverse(mesh => {
          if (!mesh.isMesh) return;
          for (const t of Object.values(mesh.material)) if (t?.isTexture && !previews.has(t)) textures.add(t);
        });
        let deadline = performance.now() + 5;
        for (const texture of textures) {
          cancelled(signal);
          renderer.initTexture(texture);
          if (priority.has(texture) || performance.now() >= deadline) {
            await nextUpload(signal);
            deadline = performance.now() + 5;
          }
        }
        cancelled(signal);
        priority.clear();
        // restore() already consumed the last parser associations. The live
        // stream needs the slot registry, not a second copy of the GLB.
        gltf.parser = null;
        prepared = true;
        signal.removeEventListener('abort', stop);
        mark('upload');
      },
      session: {
        soloGeometry: Boolean(geometry),
        deferredDetail:deferDetail,
        preload(target) { return plan.preload(apply, target); },
        start() {
          mark('control');
          plan.resetDetailFailures();
          budget.start();
          geometry?.start();
          document.addEventListener('visibilitychange', visibility);
        },
        tick(time, point, velocity, frameMs, eligible, geometryEligible) {
          geometry?.tick(time, point, velocity, geometryEligible, frameMs);
          return budget.tick(time, point, velocity, frameMs, eligible && !geometry?.busy());
        },
        suspend,
        stop: stopDetail,
        dispose() { stopDetail(); geometry?.dispose(); plan.dispose(); },
      },
    };
  } catch (error) {
    signal.removeEventListener('abort', stop);
    geometry?.dispose();
    plan.dispose();
    throw error;
  }
}
