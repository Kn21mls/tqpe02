// Godot 4.8 Variant wire format. The reader uses bytes_to_var (objects disabled).
// Packing homogeneous arrays offline keeps the Web client out of per-vertex loops.
import assert from 'node:assert/strict';
import {endianness} from 'node:os';
import {deflateSync} from 'node:zlib';
import {MeshoptSimplifier} from 'meshoptimizer';
import {Box3, Matrix3, Matrix4, Vector3} from 'three';
import bindings from '../../rc07-materials.json' with {type: 'json'};

await MeshoptSimplifier.ready;
export const cellSize = 16;
const types = {nil:0, array:28, bytes:29, ints:30, vec2:35, vec3:36, color:37};
const u32 = (...values) => Buffer.from(new Uint32Array(values).buffer);
function packed(kind, values, components, ArrayType = Float32Array) {
  if (!values.length) return u32(types.nil);
  const data = new ArrayType(values);
  assert.equal(data.byteLength % 4, 0);
  return Buffer.concat([u32(kind, data.length / components), Buffer.from(data.buffer)]);
}
function encodeSurface(s, lod) {
  return Buffer.concat([u32(types.array, lod ? 8 : 7), packed(types.vec3, s.p, 3),
    packed(types.vec3, s.n, 3), packed(types.vec2, s.uv, 2),
    packed(types.vec2, s.uv2, 2), packed(types.color, s.color, 4),
    packed(types.bytes, s.finish, 1, Uint8Array), packed(types.ints, s.index, 1, Int32Array),
    ...(lod ? [packed(types.ints,lod,1,Int32Array)] : [])]);
}
const byte = value => Math.round(255 * Math.max(0, Math.min(1, value)));
const v = new Vector3(), n = new Vector3(), world = new Vector3(), axis = new Matrix3();
const ab = new Vector3(), ac = new Vector3(), a = new Vector3(), b = new Vector3(), c = new Vector3();

function finish(mesh, materials, images, albedos) {
  const name = mesh.material.name;
  const mat = materials.get(name);
  const pbr = mat?.pbrMetallicRoughness;
  const base = pbr?.baseColorTexture;
  const xform = base?.extensions?.KHR_texture_transform ?? {};
  const file = images[base?.index];
  const binding = !mesh.geometry.attributes.uv && !base && bindings[name];
  const albedo = !binding && !base && albedos[name];
  const texture = file || binding?.texture || (albedo ? 'albedo-' + name + '.jpg' : '');
  let rgba = pbr?.baseColorFactor ?? (mat ? [1,1,1,1] : [...mesh.material.color.toArray(),mesh.material.opacity]);
  if (name === 'glass') rgba = [.19,.179,.164,.23];
  if (binding || albedo) rgba = [1,1,1,1];
  let metal = pbr?.metallicFactor ?? (mat ? 1 : mesh.material.metalness ?? 0);
  let rough = pbr?.roughnessFactor ?? (mat ? 1 : mesh.material.roughness ?? .8);
  if (/^(steel|stainless|aluminium|window_frame)/.test(name)) { rough = .30; metal = Math.min(.72, metal); }
  if (/^(door_oak|cabinet_oak|desk_laminate|chair_beech)/.test(name)) rough = .43;
  // Finish coefficients are compiled once, not material-name checks in the game.
  if (name === 'tactile_yellow2' && !texture && !mesh.material.map && Math.min(...rgba.slice(0,3)) >= .99) {
    // Same placeholder repair as Three's interior.js. Use the authored finish
    // from this very GLB; no global exposure, geometry or texture replacement.
    const reference = materials.get('tactile_yellow')?.pbrMetallicRoughness?.baseColorFactor;
    if (reference && reference[0] > reference[1] && reference[1] > reference[2]) {
      rgba = [...reference.slice(0,3).map((value,i) => value*.63 + [.47,.41,.29][i]*.37),rgba[3]];
      rough = Math.max(.68,rough);
    }
  }
  if (name === 'floor_f2') rough = .42;
  if (name === 'stair') rough = .53;
  if (/^room_/.test(name)) rough = .50;
  if (/^locker_(door|steel)/.test(name)) { rough = .39; metal = .18; }
  const strength = mat?.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1;
  const emission = mat?.emissiveFactor ?? mesh.material.emissive?.toArray() ?? [0,0,0];
  let light = Math.min(2.5, Math.max(...emission) * strength);
  if (/blind|plenum|grid_bronze/.test(name)) light = 0;
  const panel = /^(led_panel|led_off|kz_led_panel_600_|fluor_tube|Panel diffuser)/.test(name);
  if (panel) {
    light = name.endsWith('off') ? 1.17 : 1.58;
    rgba = [1,.98,.94,1];
  }
  if (name === 'drop_light') { light = 2.14; rgba = [1,.74,.40,1]; }
  if (name === 'nis305_fixture_unlit') light = 0;
  if (/Тёплая нить/.test(name)) { rgba = [1,.58,.24,1]; light = 2.5; }
  if (name==='grid_bronze' || name==='plenum') {
    rgba = name==='grid_bronze' ? [.15,.112,.08,1] : [.132,.100,.074,1];
    rough=.78; metal=0;
  }
  const glass = mat?.alphaMode === 'BLEND' || rgba[3] < .995;
  // CUSTOM0 alpha is an exact byte-sized role, not opacity (COLOR.a is opacity).
  // Keep collision, layout, LOD selection and surface grouping independent of it.
  const role = name === 'nis305_fixture_unlit' ? 16 : panel ? 32 :
    /^(blind|roller_blind|vertical_blind|stair_blind|curtain_cream)/.test(name) ? 48 :
    name === 'grid_bronze' || name === 'plenum' ? 64 :
    name === 'ceiling' ? 80 : name === 'ceiling_diag' ? 125 :
    /Тёплая нить/.test(name) ? 156 : name === 'glass' ? 176 :
    /^(stair$|courtyard$|room_305_floor|Oral • Керамогранит|NiS • InfoCenter terrazzo|hall_maple|V15 • спортивное)/.test(name) ? 208 :
    name === 'f3_lino_light' ? 224 : /^room_/.test(name) ? 236 :
    name === 'floor_f2' ? 244 : /^floor_f/.test(name) ? 255 : 0;
  const detail = /^(text_|leaf_|plant_|kz_knob|V54 • Печать|V77 · Стекло подвесок|V77 · Никель|77 · Молочная глазурь|77 · Ультрамариновый)/.test(name);
  return {texture, binding, albedo, rgba, glass, detail, uv2: Boolean(mesh.geometry.attributes.uv1),
    offset: xform.offset ?? [0,0], scale: xform.scale ?? [1,1], angle: xform.rotation ?? 0,
    flags: [byte(rough),byte(metal),byte(light / 2.5),role]};
}

// Local presentation metadata only. Mirror the current Three.js groundStepSurface
// classification; zero means ordinary tile/stone or an unknown material.
export function footstepMaterial(name) {
  if (name === 'f3_lino_light') return 4;
  if (name === 'V15 • спортивное покрытие' || name === 'V15 • синяя разметка' ||
      name === 'court_white') return 3;
  if (name === '77 · Антрацитовый ворс' || /carpet|rubber|fabric/i.test(name)) return 2;
  if (name === 'hall_maple' || /wood|oak|parquet/i.test(name)) return 1;
  return 0;
}
function addFootstepRun(runs, first, end, kind) {
  const last = runs.length;
  if (last && runs[last - 1] === kind && runs[last - 2] === first) runs[last - 2] = end;
  else runs.push(first,end,kind);
}

function newZone(id) {
  return {id, bounds:new Box3(), surfaces:new Map(), triangles:0};
}
function surfaceFor(zone, mat, solid, collisionOnly, lockerLeaf) {
  const key = [mat.texture,mat.glass,mat.uv2,solid,collisionOnly,lockerLeaf].join('/');
  if (!zone.surfaces.has(key)) zone.surfaces.set(key, {
    texture: mat.texture, glass: mat.glass, solid, collisionOnly, lockerLeaf, p:[], n:[], uv:[], uv2:[], color:[], finish:[], index:[], footsteps:[]
  });
  return zone.surfaces.get(key);
}
export function packMap({meshes, doors, byHinge, gltf, images, albedos, movable = new Map()}) {
  assert.equal(endianness(), 'LE', 'The pinned Godot targets and generator require LE');
  const materials = new Map();
  for (const m of gltf.materials) if (!materials.has(m.name)) materials.set(m.name, m);
  const zones = new Map(), leaves = new Map(), furniture = new Map(), bounds = new Box3();
  function getZone(key, bins=zones) {
    if (!bins.has(key)) bins.set(key, newZone(key));
    return bins.get(key);
  }
  let rejected = 0;
  const inverse = new Matrix4(), combined = new Matrix4();
  for (const mesh of meshes) {
    const hinge = doors.get(mesh);
    const model = mesh.matrixWorld;
    const target = hinge ? getZone(byHinge.get(hinge), leaves) : null;
    const owned = movable.get(mesh);
    assert.ok(!owned || !hinge, 'A moving prop cannot own a hinged surface');
    if (hinge) inverse.copy(hinge.matrixWorld).invert();
    const transform = hinge ? combined.multiplyMatrices(inverse,model) : model;
    const reverse = transform.determinant() >= 0; // glTF CCW, Godot CW
    axis.getNormalMatrix(transform);
    const {position,normal,uv,uv1,color} = mesh.geometry.attributes;
    assert.ok(normal && position, 'Every RC07 surface needs position and normal');
    const index = mesh.geometry.index?.array;
    const mat = finish(mesh,materials,images,albedos);
    const footstep = footstepMaterial(mesh.material.name);
    const map = new Map();
    const angle = mat.binding ? mat.binding.rotation * Math.PI / 180 : mat.angle;
    const co = Math.cos(angle), si = Math.sin(angle);
    function put(s,id,point,prop) {
      let cache = map.get(s);
      if (!cache) { cache = new Map(); map.set(s, cache); }
      const old = cache.get(id);
      if (old !== undefined) { s.index.push(old); return; }
      const next = s.p.length / 3;
      cache.set(id,next); s.index.push(next);
      v.copy(point);
      if (hinge) v.applyMatrix4(inverse);
      else if (prop) v.sub(prop.home);
      n.fromBufferAttribute(normal,id).applyMatrix3(axis).normalize();
      s.p.push(v.x,v.y,v.z); s.n.push(n.x,n.y,n.z);
      if (mat.binding) {
        const [sx,sy,sz] = mat.binding.scale;
        world.copy(n);
        if (hinge) world.transformDirection(hinge.matrixWorld);
        if (Math.abs(world.y) > .67) s.uv.push(co*point.x*sx+si*point.z*sy,1-si*point.x*sx+co*point.z*sy);
        else s.uv.push((point.x*world.z-point.z*world.x)*sx/Math.hypot(world.x,world.z),1-point.y*sz);
      } else if (mat.albedo) s.uv.push(point.x / mat.albedo, 1-point.z / mat.albedo);
      else if (mat.texture) {
        assert.ok(uv, 'Missing UV0 for ' + mat.texture);
        const x = uv.getX(id)*mat.scale[0], y = uv.getY(id)*mat.scale[1];
        s.uv.push(mat.offset[0]+co*x-si*y,mat.offset[1]+si*x+co*y);
      }
      if (uv1) s.uv2.push(uv1.getX(id),uv1.getY(id));
      const [r,g,b,a] = mat.rgba;
      // Store linear colour with a square-root transfer to avoid crushing dark finishes in UNORM8.
      s.color.push(Math.sqrt(r*(color?.getX(id) ?? 1)),Math.sqrt(g*(color?.getY(id) ?? 1)),
        Math.sqrt(b*(color?.getZ(id) ?? 1)),a*(color?.itemSize === 4 ? color.getW(id) : 1));
      s.finish.push(...mat.flags);
    }
    for (let i=0;i<(index?.length ?? position.count);i+=3) {
      const ia=index?.[i]??i, ib=index?.[i+1]??i+1, ic=index?.[i+2]??i+2;
      a.fromBufferAttribute(position,ia).applyMatrix4(model);
      b.fromBufferAttribute(position,ib).applyMatrix4(model);
      c.fromBufferAttribute(position,ic).applyMatrix4(model);
      const area = ab.subVectors(b,a).cross(ac.subVectors(c,a)).lengthSq();
      if (area < 1e-16) { rejected++; continue; }
      const large = Math.max(a.x,b.x,c.x)-Math.min(a.x,b.x,c.x)>8 || Math.max(a.z,b.z,c.z)-Math.min(a.z,b.z,c.z)>8;
      const key = large ? 'shell' : Math.floor((a.x+b.x+c.x)/(3*cellSize))+'_'+Math.floor((a.z+b.z+c.z)/(3*cellSize));
      const prop = owned?.get(ia);
      assert.ok(!owned || (prop === owned.get(ib) && prop === owned.get(ic)),
        'Furniture must own the whole source triangle');
      // Exactly one owner per source triangle: its moving body OR its original
      // visual and static collision tile, never both.
      const zone = prop ? getZone(prop.id,furniture) : target ?? getZone(key);
      // The F1 grout is itself a walking surface at the ground-floor spawn,
      // not a decal. Keep it even where its narrow triangles are tiny.
      const support = mesh.material.name === '77 · Межплиточный шов';
      const collisionOnly = mesh.userData.collisionOnly === true;
      const solid = collisionOnly || (!hinge && !mesh.userData.visualOnly &&
        !mat.detail && (support || area > 1e-6 || mat.glass));
      const s = surfaceFor(zone,mat,solid,collisionOnly,mesh.userData.lockerLeaf === true);
      zone.bounds.expandByPoint(a).expandByPoint(b).expandByPoint(c);
      bounds.expandByPoint(a).expandByPoint(b).expandByPoint(c);
      if (!collisionOnly) zone.triangles++;
      // The collision builder reads surfaces in this same order. Store only
      // walkable non-default faces without changing vertices, winding or indices.
      if (solid && footstep && Math.abs(ab.y) >= .55 * Math.sqrt(area)) {
        const face = s.index.length / 3;
        addFootstepRun(s.footsteps,face,face+1,footstep);
      }
      put(s,ia,a,prop);
      if (reverse) { put(s,ic,c,prop); put(s,ib,b,prop); }
      else { put(s,ib,b,prop); put(s,ic,c,prop); }
    }
  }
  return {zones, leaves, furniture, bounds, rejected};
}

// A single 16 m × 16 m surface can span all three levels. A camera inside its
// AABB never selects a lower index LOD. Only partition the dense, purely
// decorative meshes, in author space, before encoding. No vertex moves: points
// shared across the small bins have identical full-precision attributes.
function* batches(s, detail) {
  if (!detail || s.index.length < 36000) {
    yield s;
    return;
  }
  const bins = new Map();
  for (let i=0;i<s.index.length;i+=3) {
    const a=s.index[i]*3, b=s.index[i+1]*3, c=s.index[i+2]*3;
    const cell=(axis,width)=>Math.floor((s.p[a+axis]+s.p[b+axis]+s.p[c+axis])/(3*width));
    const key=cell(0,8)+'/'+cell(1,4)+'/'+cell(2,8);
    let dst=bins.get(key);
    if (!dst) {
      dst={texture:s.texture,glass:s.glass,solid:s.solid,p:[],n:[],uv:[],uv2:[],
        color:[],finish:[],index:[],remap:new Map()};
      bins.set(key,dst);
    }
    for (let j=i;j<i+3;j++) {
      const id=s.index[j];
      let local=dst.remap.get(id);
      if (local===undefined) {
        local=dst.p.length/3;
        dst.remap.set(id,local);
        dst.p.push(s.p[id*3],s.p[id*3+1],s.p[id*3+2]);
        dst.n.push(s.n[id*3],s.n[id*3+1],s.n[id*3+2]);
        if (s.uv2.length) dst.uv2.push(s.uv2[id*2],s.uv2[id*2+1]);
        for (let k=0;k<4;k++) {
          dst.color.push(s.color[id*4+k]);
          dst.finish.push(s.finish[id*4+k]);
        }
      }
      dst.index.push(local);
    }
  }
  yield* bins.values();
}

// ErrorAbsolute uses the same metres as the renderer. The single extra index
// stream references the original vertex buffer. Border locks keep cut edges;
// never simplify the shell, solids, hinged doors, glass, lettering textures,
// or the real sight holes of the three locker paints.
const detailError=0.012;
function detailLod(s) {
  if (s.index.length < 1800) return null;
  const [lod,error]=MeshoptSimplifier.simplifyWithAttributes(
    new Uint32Array(s.index),new Float32Array(s.p),3,new Float32Array(s.n),3,
    [0.02,0.02,0.02],null,0,detailError,['ErrorAbsolute','LockBorder','Prune']);
  if (!lod.length || lod.length > s.index.length*.65 || error>detailError) return null;
  return lod;
}

export function encodeZones(zones) {
  const descriptors = [], frames = [];
  for (const {id,bounds,triangles,surfaces} of zones) {
    const parts = [];
    for (const s of surfaces.values()) {
      if (s.collisionOnly) continue;
      const detail = /^-?\d+_-?\d+$/.test(id) && !s.glass && !s.solid && !s.texture;
      for (const batch of batches(s,detail)) {
        const lod = detail ? detailLod(batch) : null;
        const part = {texture:s.texture,glass:s.glass,solid:s.solid,triangles:batch.index.length/3};
        if (s.lockerLeaf) part.lockerLeaf=true;
        if (lod) part.lod = {error:detailError,triangles:lod.length/3};
        parts.push(part);
        frames.push(encodeSurface(batch,lod));
      }
    }
    descriptors.push({id, min:bounds.min.toArray(), max:bounds.max.toArray(),triangles,parts});
  }
  const raw = Buffer.concat([u32(types.array,frames.length),...frames]);
  return {data:deflateSync(raw,{level:6}),rawBytes:raw.length,descriptors};
}

// Static collision chunks use raw float32 XYZ triples: no UVs, normals, meshes,
// renderer readbacks or render residency dependence. Exact same indices/winding
// as the solid visual surfaces. Tiny trim and hinge bodies remain separate.
export function encodeCollision(zone) {
  const parts = [...zone.surfaces.values()].filter(s => s.solid);
  const vertices = parts.reduce((n,s) => n+s.index.length,0);
  if (!vertices) return null;
  const raw = new Float32Array(vertices*3);
  let at=0;
  const footsteps = [];
  for (const {p,index,footsteps:runs=[]} of parts) {
    const first = at / 9;
    for (let i=0;i<runs.length;i+=3) {
      addFootstepRun(footsteps,first+runs[i],first+runs[i+1],runs[i+2]);
    }
    for (const id of index) {
      const offset = id*3;
      raw[at++]=p[offset]; raw[at++]=p[offset+1]; raw[at++]=p[offset+2];
    }
  }
  assert.equal(at,raw.length);
  return {data:deflateSync(raw,{level:6}), rawBytes:raw.byteLength, footsteps};
}

// The edited lobby and lockers share large arrays with the server profile.
// Store long exact byte runs as references into the checked base tile. This
// is a lossless offline delta, not a dependency on a network pack or patcher.
export function deltaBlocks(base, target) {
  const block = 1024;
  const catalog = new Map();
  function checksum(buf, start) {
    let a=0, b=0;
    for (let i=start; i<start+block; ++i) { a+=buf[i]; b+=a; }
    return [a,b];
  }
  // The weak rolling checksum is an index only. Compare the actual bytes before reuse.
  const key=(a,b)=>a+b*262144;
  for (let i=0; i+block<=base.length; i+=block) {
    const [a,b]=checksum(base,i);
    catalog.set(key(a,b),i);
  }
  const ops=[], data=[];
  let literal=0;
  function flush(i) {
    if (i===literal) return;
    data.push(target.subarray(literal,i));
    ops.push(-1,i-literal);
  }
  let a=0,b=0,reset=true;
  for (let i=0; i+block<=target.length;) {
    if (reset) { [a,b]=checksum(target,i); reset=false; }
    const at=catalog.get(key(a,b));
    if (at!==undefined && !base.compare(target,i,i+block,at,at+block)) {
      let start=i, origin=at;
      while (start>literal && origin>0 && target[start-1]===base[origin-1]) { --start; --origin; }
      let end=i+block, j=at+block;
      while (end<target.length && j<base.length && target[end]===base[j]) { ++end; ++j; }
      flush(start);
      ops.push(origin,end-start);
      literal=end;
      i=end;
      reset=true;
    } else {
      b-=block*target[i];
      a+=target[i+block]-target[i];
      b+=a;
      ++i;
    }
  }
  flush(target.length);
  return {ops,bytes:Buffer.concat(data)};
}
