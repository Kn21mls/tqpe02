// Offline conversion of the exact room-305 release. Uses the existing server's
// meshopt decoder + fixture and hinge fitting. No JS runtime ships in the game.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile, readdir, unlink} from 'node:fs/promises';
import {inflateSync,deflateSync} from 'node:zlib';
import {Vector3} from 'three';
import {readArenaMap} from '../../tools/export_arena_collision.js';
import {loadMapCollision,readPackedMapJSON} from '../../tools/check_map_geometry.js';
import {isPairedAtriumLeaf,pairedRoomLeaf,roomDoorKeys} from '../../doors.js';
import bindings from '../../rc07-materials.json' with {type:'json'};
import {buildEveningField} from '../../after-hours-field.js';
import {cellSize,deltaBlocks,encodeCollision,encodeZones,packMap} from './world-pack.mjs';

import {loadSoloCollision} from './world-solo.mjs';
import {bindLockerPeeks} from './world-locker-peek.mjs';
import {selectFurniture, furnitureHulls} from './world-furniture.mjs';

const out = new URL('../assets/world/generated/',import.meta.url);
const src = new URL('../../dist/room-305/',import.meta.url);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = name => readFile(new URL(name,src));
const json = async name => JSON.parse(await read(name));
const files = new Set();
const hashes = {};
// Keep the old verified pack usable if a late geometry assertion fails.
// Only publish changed buffers after both profiles have finished, index last.
const changed = new Map();
async function emit(name,data) {
  assert.match(name,/^[\w.-]+$/);
  files.add(name);
  hashes[name] = sha(data);
  const url = new URL(name,out);
  const old = await readFile(url).catch(()=>null);
  if (!old || sha(old) !== hashes[name]) changed.set(name,data);
}
async function texture(name,data) {
  await emit(name,data);
  const sidecar = new URL(name+'.import',out);
  try {
    await writeFile(sidecar,'[remap]\nimporter="texture"\ntype="CompressedTexture2D"\n\n[params]\ncompress/mode=0\nmipmaps/generate=true\ndetect_3d/compress_to=0\n',{flag:'wx'});
  } catch (error) { if (error.code !== 'EEXIST') throw error; }
}
const {map,bytes} = await readArenaMap(true);
assert.equal(map.geometry.sha256,'dd9b24c8d628e0aac8775b1f3d6ed13881e957d46869c39babedc2abccd8f5da');
assert.equal(map.version,'93dc77f6a176cd26f91ac7544fde2fa4b365791fca557e3a5283ac6f12d108d6');
assert.equal(bytes.length,18_557_200);
const gltf = readPackedMapJSON(bytes);
assert.ok(gltf.images.every(i=>!i.uri && i.bufferView!==undefined));
const extras = gltf.nodes.flatMap(node=>node.extras?.nis_id ? [node.extras.nis_id] : []);
assert.equal(extras.length,0,'RC07 has no authored nis_id nodes. Review new IDs before switching maps.');
const navFile = 'maps/nav-network-v1-'+map.version+'.json';
const interactionsFile = 'maps/interactions-v1-'+map.version+'.json';
const navigation = await json(navFile), sidecar = await json(interactionsFile);
for (const file of [navigation,sidecar]) {
  assert.equal(file.version,map.version);
  assert.equal(file.geometrySha256,map.geometry.sha256);
}
assert.equal(navigation.nodes.length,navigation.links.length);
for (const node of [...navigation.links.flat(),navigation.hunter,...navigation.tasks]) {
  assert.ok(Number.isInteger(node) && navigation.nodes[node]);
}
await mkdir(out,{recursive:true});
const binaryOffset = bytes.readUInt32LE(12)+28;
const imageFiles = [];
for (const [i,image] of gltf.images.entries()) {
  const view = gltf.bufferViews[image.bufferView];
  const offset = binaryOffset+(view.byteOffset??0);
  const file = 'image-'+i+(image.mimeType==='image/png'?'.png':'.jpg');
  assert.equal(view.buffer,0);
  imageFiles.push(file);
  await texture(file,bytes.subarray(offset,offset+view.byteLength));
}
const images = gltf.textures.map(t=>imageFiles[t.source]);
const bake = await json('floor-irradiance.json');
for (let i=1;i<=3;i++) {
  const file = 'floor-light-f'+i+'.png';
  await texture(file,await read(file));
}
for (const file of new Set(Object.values(bindings).map(b=>b.texture))) {
  await texture(file,await read('v91/'+file));
}
for (const name of Object.keys(bake.albedo)) {
  const file = 'albedo-'+name+'.jpg';
  await texture(file,await read(file));
}
const field = await read('school-field-dd9b24c8d628e0aa-r2.bin');
assert.equal(inflateSync(field).length,256*192*24*4);
await emit('field.bin',field);

await texture('night-panels.png',await read('night-panels.png'));
const lamps = await json('atrium-lamps.json');
assert.equal(lamps.length % 3,0);

// The server-compatible profile is unchanged. A local round references the
// same bytes for each unaffected visual/collision tile rather than a second map.
async function prepare(solo) {
  async function binary(name, {data,rawBytes}) {
    if (!solo || hashes[name]===sha(data)) {
      if (!solo) await emit(name,data);
      return {file:name,rawBytes};
    }
    const file = 'solo-'+name;
    if (hashes[name]) {
      const base = inflateSync(changed.get(name) ?? await readFile(new URL(name,out)));
      const target = inflateSync(data);
      const {ops,bytes}=deltaBlocks(base,target);
      const packed = deflateSync(bytes);
      // Use a self-contained tile if the delta or command stream is not smaller.
      if (bytes.length && ops.length <= 8192 && packed.length+JSON.stringify(ops).length < data.length*.85) {
        await emit(file,packed);
        return {file,rawBytes,delta:{base:name,length:base.length,literals:bytes.length,ops,sha256:sha(target)}};
      }
    }
    await emit(file,data);
    return {file,rawBytes};
  }
  const source = solo ? await loadSoloCollision(bytes,map.geometry.sha256)
    : await loadMapCollision(bytes,{extended:true,room305:true,rc07:true});
  const {meshes,doors,hit} = source;
  const keys = roomDoorKeys(doors);
  let root = doors.keys().next().value;
  while (root.parent) root = root.parent;
  if (!solo) {
    const evening = buildEveningField(root);
    await emit('evening.bin',deflateSync(evening.texture.image.data));
  }
  const byHinge = new Map([...keys].map(([key,hinge])=>[hinge,key]));
  assert.equal(keys.size,new Set(doors.values()).size,'Duplicate hinge IDs');
  const interactions = {covers:solo ? source.covers : sidecar.interactions.covers,doors:[]};
  // The older interactions sidecar predates the repaired oriented hinges. Recompute
  // the same closed-space keys, matrices and mirrored links as room-school.js.
  for (const [key,hinge] of keys) {
    const leaf = hinge.userData.leafBounds;
    const pair = byHinge.get(pairedRoomLeaf(hinge));
    assert.ok(leaf && leaf.min.x > -.01 && leaf.max.x > .48 && leaf.max.z-leaf.min.z < .1);
    interactions.doors.push({key,...(pair?{pair}:{}),
      ...(solo && isPairedAtriumLeaf(hinge)?{independent:true}:{}),
      ...(solo && hinge.userData.defaultAngle?{initialAngle:hinge.userData.defaultAngle}:{}),
      min:leaf.min.toArray(),max:leaf.max.toArray(),
      center:hinge.localToWorld(leaf.getCenter(new Vector3())).toArray(),matrix:hinge.matrixWorld.toArray()});
  }
  assert.equal(interactions.doors.length,solo?91:89);
  assert.equal(interactions.doors.filter(d=>d.pair).length,solo?4:2);
  if (solo) {
    assert.equal(interactions.doors.filter(d=>d.independent).length,2);
    assert.equal(interactions.doors.filter(d=>d.initialAngle).length,3);
  }
  const review = map.operatorsReview;
  const floors = {};
  for (const spawn of [...map.spawns,review.entry]) {
    const floor = hit(new Vector3(...spawn.position),new Vector3(0,-1,0),2.5);
    assert.ok(floor,'Missing support for '+spawn.id);
    floors[spawn.id] = floor.point.toArray();
  }
  const ids = [...map.spawns,review.entry,...review.seats,review.screen,...interactions.covers]
    .map(e=>e.id).concat(review.roomId,interactions.doors.map(d=>d.key));
  assert.ok(ids.every(id => typeof id === 'string' && id.length));
  assert.equal(ids.length,new Set(ids).size,'Duplicate gameplay ID');
  assert.equal(interactions.covers.length,solo?371:383);
  const selected = solo ? selectFurniture(source,map) : null;
  const {zones,leaves,furniture,bounds,rejected} = packMap({meshes,doors,byHinge,gltf,images,albedos:bake.albedo,movable:selected?.owners});
  if (solo) bindLockerPeeks(interactions.covers,zones);
  assert.equal(leaves.size,keys.size,'Not every fitted hinge has a visual');
  assert.ok(zones.has('shell') && zones.has('4_2'));
  const tiles = [];
  for (const zone of zones.values()) {
    const {data,rawBytes,descriptors} = encodeZones([zone]);
    const visual = await binary('zone-'+zone.id+'.bin',{data,rawBytes});
    const hull = encodeCollision(zone);
    const collision = hull ? await binary('solid-'+zone.id+'.bin',hull) : null;
    if (hull?.footsteps.length) collision.footsteps = hull.footsteps;
    tiles.push({...descriptors[0],...visual,collision});
  }
  const leafData = encodeZones(leaves.values());
  const leafFile = await binary('doors.bin',leafData);
  const props = [];
  if (selected) {
    assert.equal(furniture.size,selected.selected.length,'Only audited furniture may leave static tiles');
    for (const {prop,spec} of selected.selected) {
      const zone = furniture.get(prop.id);
      const total = prop.parts.reduce((sum,p)=>sum+p.triangles.length/3,0);
      assert.equal(zone.triangles,total,'Each prop triangle leaves the static tile exactly once');
      assert.equal(total,spec.triangles,'Pinned furniture visual coverage changed: '+prop.id);
      const solid = [...zone.surfaces.values()].reduce((sum,s)=>sum+(s.solid?s.index.length/3:0),0);
      assert.equal(solid,spec.solid,'Incomplete static furniture collision: '+prop.id);
      const {data,rawBytes,descriptors} = encodeZones([zone]);
      const file = prop.id==='leather_red#1lgoxff' ? 'solo-furniture.bin'
        : 'solo-furniture-'+prop.id.replace('#','-')+'.bin';
      await emit(file,data);
      props.push({...descriptors[0],file,rawBytes,
        home:prop.home.toArray(),mass:prop.mass,solidTriangles:solid,hulls:furnitureHulls(prop)});
    }
  }
  const all = [...tiles,...leafData.descriptors,...props];
  const audit = {
    mapVersion:map.version,geometrySha256:map.geometry.sha256,sourceBytes:bytes.length,
    sourceNodes:gltf.nodes.length,sourceMeshes:gltf.meshes.length,sourceMaterials:gltf.materials.length,
    sourceImages:gltf.images.length,sourceNisIds:extras.length,
    min:bounds.min.toArray(),max:bounds.max.toArray(),zones:tiles.length,hinges:leaves.size,
    covers:interactions.covers.length,navPoints:navigation.nodes.length,
    triangles:all.reduce((sum,t)=>sum+t.triangles,0),degenerateTrianglesSkipped:rejected,
    collisionTriangles:[...zones.values()].flatMap(z=>[...z.surfaces.values()])
      .reduce((sum,s)=>sum+(s.solid?s.index.length/3:0),0),
    ventedLockers:interactions.covers.filter(c=>c.lockerMotion).length,
    navigationSha256:sha(await read(navFile)),coverSourceSha256:solo
      ? sha(JSON.stringify(interactions.covers)) : sha(await read(interactionsFile)),
    ids:ids.length,duplicateIds:0,missingRequiredIds:0
  };
  for (const tile of all) for (const part of tile.parts) {
    assert.ok(!part.texture || files.has(part.texture),'Unresolved RC07 texture: '+part.texture);
  }
  assert.equal(tiles.reduce((n,t)=>n+(t.collision?.rawBytes??0),0),audit.collisionTriangles*36);
  return {floors,interactions,tiles,audit,...(solo?{furniture:props}:{}),
    doors:{...leafFile,leaves:leafData.descriptors}};
}
const network = await prepare(false);
const solo = await prepare(true);
for (const door of network.interactions.doors)
  assert.ok(solo.interactions.doors.some(x=>x.key===door.key),'Solo lost shared door '+door.key);
const index = {format:1,map,lamps,cellSize,bake,navigation,...network,solo,hashes:{...hashes}};
await emit('index.json',JSON.stringify(index)+'\n');
for (const [file,data] of changed) await writeFile(new URL(file,out),data);
for (const file of await readdir(out)) {
  if (/^(?:(?:solo-)?(?:zone|solid)-[a-z0-9_-]+|solo-furniture(?:-[a-z0-9_-]+)?)\.bin$/.test(file) && !files.has(file)) await unlink(new URL(file,out));
}
console.log('RC07 Godot import ready',JSON.stringify(network.audit,null,2));
console.log('RC07 local overlays',JSON.stringify(solo.audit,null,2));
