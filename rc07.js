// Only the isolated Solo build imports this adapter. RC07 has baked out Blender's
// projection nodes, but has not exported their UVs. Preserve all authored UVs.
import {BufferAttribute, LinearFilter, LinearMipmapLinearFilter, LinearMipmapNearestFilter, Matrix3, Matrix4, RepeatWrapping, SRGBColorSpace, TextureLoader, Vector3} from 'three';
import bindings from './rc07-materials.json' with {type:'json'};
import {readParts} from './rc07-transfer.js';
import {fieldDigest} from './school-field.js';
export {createRoom305Light} from './room-305-light.js';
import {repairRC07Fixtures} from './rc07-fixtures.js';
export {lightOralHall} from './oral-hall.js';
import {restoreOralHall} from './oral-hall.js';

export async function loadFinishes(open) {
  const loader = new TextureLoader();
  const finishes = new Map();
  await Promise.all([...new Set(Object.values(bindings).map(b => b.texture))].map(async file => {
    const map = await (open ? open('v91-' + file) : loader.loadAsync('v91/' + file));
    map.colorSpace = SRGBColorSpace;
    map.wrapS = map.wrapT = RepeatWrapping;
    finishes.set(file, map);
  }));
  return finishes;
}

export function project(mesh, {scale:[sx,sy,sz],rotation}) {
  // Project in rest space once, before splitting doors or moving furniture.
  const matrix = mesh.matrixWorld.clone();
  if (mesh.isInstancedMesh) {
    const instance = new Matrix4();
    mesh.getMatrixAt(0, instance);
    matrix.multiply(instance);
  }
  const normalMatrix = new Matrix3().getNormalMatrix(matrix);
  const p = new Vector3(), n = new Vector3();
  const {position, normal} = mesh.geometry.attributes;
  const uv = new BufferAttribute(new Float32Array(position.count * 2), 2);
  const a = rotation * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).applyMatrix4(matrix);
    n.fromBufferAttribute(normal, i).applyNormalMatrix(normalMatrix);
    if (Math.abs(n.y) > .67) {
      uv.setXY(i, c*p.x*sx+s*p.z*sy, s*p.x*sx-c*p.z*sy);
    } else {
      uv.setXY(i, (p.x*n.z-p.z*n.x)*sx/Math.hypot(n.x,n.z), p.y*sz);
    }
  }
  mesh.geometry.setAttribute('uv', uv);
}

export function restore(gltf, finishes, bake, {soloV101 = false} = {}) {
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(mesh => {
    if (!mesh.isMesh || mesh.geometry.attributes.uv) return;
    const material = mesh.material;
    const binding = bindings[material.name];
    if (!binding || (!soloV101 && gltf.parser.associations.get(material)?.materials !== binding.index)) return;
    // One material may be shared by several primitives.
    const map = finishes.get(binding.texture);
    if (material.map && material.map !== map) return;
    project(mesh, binding);
    material.map = map;
    material.color.setRGB(1,1,1);
    // Keep the irradiance receivers, skip their older fallback albedo.
    delete bake.albedo[material.name];
  });
}

export async function readGeometry(loader, geometry, report, {soloV101 = false} = {}) {
  if (!soloV101 && geometry.sha256 !== fieldDigest) throw Error('RC07 manifest mismatch');
  const data = await readParts(geometry.url, geometry.bytes, report, {gzip:true});
  if (globalThis.crypto?.subtle) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    const hex = Array.from(digest, byte => byte.toString(16).padStart(2,'0')).join('');
    if (hex !== geometry.sha256) throw Error('Room 305 geometry hash mismatch');
  }
  return parseGeometry(loader, data.buffer, {soloV101});
}

// One walnut board of v101 was exported with a texture but no UV set, so its
// shader never linked and the board stayed invisible. It samples one point.
export function giveMissingUV(scene) {
  scene.traverse(({isMesh, geometry, material}) => {
    if (!isMesh || !material.map || material.map.channel <= 3) return;
    material.map.channel = 0;
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(2 * geometry.attributes.position.count), 2));
  });
}

export async function parseGeometry(loader, bytes, {soloV101 = false} = {}) {
  // Both the full asset and the verified streaming core are self-contained.
  // Use img for object URLs: the isolated CSP forbids fetch(blob:).
  let failed = false;
  loader.manager.onError = () => { failed = true; };
  loader.register(parser => {
    if (parser.json.images?.some(image => image.uri) || parser.json.buffers?.some(buffer => buffer.uri)) {
      throw Error('RC07 geometry must not fetch external resources');
    }
    parser.textureLoader = new TextureLoader(loader.manager);
    return {name:'RC07_embedded_images'};
  });
  const gltf = await loader.parseAsync(bytes, 'maps/');
  if (failed) throw Error('RC07 image decode failed');
  // Before collision trees and static physics so raycasts match the visible fixtures.
  if (!soloV101) {
    repairRC07Fixtures(gltf.scene);
    restoreOralHall(gltf.scene);
  } else {
    giveMissingUV(gltf.scene);
  }
  return gltf;
}

// Filter only mipmapped base color maps. Packed lighting, masks, normal
// maps, and signs with deliberately non-mipped art keep their authored setup.
export function sharpenFinishes(renderer, finishes, model, quality = 'medium') {
  const max = renderer.capabilities.getMaxAnisotropy();
  const desired = quality === 'potato' ? 1 : quality === 'low' || quality === 'adaptive' ? 4 : 8;
  const samples = Math.max(1, Math.min(desired, max));
  const textures = new Set(finishes.values());
  model?.traverse(mesh => {
    if (!mesh.isMesh) return;
    for (const material of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) {
      if (material?.isMeshStandardMaterial && !material.transparent && material.alphaTest === 0) {
        const map = material.map;
        if (map?.colorSpace === SRGBColorSpace && map !== material.emissiveMap) textures.add(map);
      }
    }
  });
  for (const texture of textures) {
    if (texture.magFilter !== LinearFilter ||
      ![LinearMipmapLinearFilter, LinearMipmapNearestFilter].includes(texture.minFilter) ||
      (!texture.generateMipmaps && !texture.mipmaps?.length)) continue;
    if (texture.anisotropy !== samples) {
      texture.anisotropy = samples;
      texture.needsUpdate = true;
    }
  }
}

export async function upload(renderer, root, bake, field, paint) {
  const textures = new Set([field,bake.light1,bake.light2,bake.light3,bake.panelAtlas,bake.panelPool]);
  for (const entry of Object.values(bake.albedo)) textures.add(entry.map);
  root?.traverse(mesh => {
    if (mesh.isMesh) for (const t of Object.values(mesh.material)) if (t?.isTexture) textures.add(t);
  });
  let start = performance.now();
  for (const texture of textures) {
    if (!texture) continue;
    renderer.initTexture(texture);
    if (performance.now()-start > 6) {
      await paint();
      start = performance.now();
    }
  }
}
