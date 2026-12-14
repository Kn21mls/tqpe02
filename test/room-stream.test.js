import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry, Mesh, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Scene, Texture} from 'three';
import {bindStreamTextures, replaceStreamTextures} from '../room-stream.js';

function fixture() {
  const scene = new Scene(), geometry = new BoxGeometry();
  const original = new Texture({width:128, height:32});
  original.colorSpace = SRGBColorSpace;
  original.flipY = false;
  original.channel = 1;
  original.anisotropy = 4;
  original.wrapT = RepeatWrapping;
  const transformed = original.clone();
  transformed.offset.set(.5, .3);
  transformed.rotation = .4;
  transformed.repeat.set(2, 6);
  transformed.updateMatrix();
  const first = new MeshStandardMaterial({map:original,emissiveMap:original});
  const second = new MeshStandardMaterial({map:transformed});
  const other = new MeshStandardMaterial({map:new Texture()});
  scene.add(new Mesh(geometry,first),new Mesh(geometry,first),new Mesh(geometry,[second,other]));
  const associations = new Map([[original,{textures:0}], [transformed,{textures:0}]]);
  const gltf = {scene,parser:{associations,json:{textures:[{source:5}]}}};
  const chunk = {images:[5]};
  const targets = bindStreamTextures(gltf,[chunk]);
  return {gltf, chunk, targets, original, transformed, first, second, other};
}

test('promote all shared and transformed slots atomically without resizing immutable WebGL storage', () => {
  const {gltf, chunk, targets, original, transformed, first, second, other} = fixture();
  const unbound = other.map, versions = [first.version, second.version], objects = [...gltf.scene.children];
  const image = {width:2048, height:512};
  let released = 0;
  for (const previous of [original,transformed]) previous.addEventListener('dispose', () => {
    assert.equal(first.map.image, image);
    assert.equal(second.map.image, image);
    released++;
  });
  const uploaded = [];
  replaceStreamTextures(targets, chunk, image, texture => {
    assert.equal(first.map, original);
    assert.equal(second.map, transformed);
    uploaded.push(texture);
  });
  assert.equal(released,2);
  assert.equal(uploaded.length,2);
  assert.equal(first.emissiveMap,first.map);
  assert.equal(first.map.source,second.map.source);
  assert.notEqual(first.map.source,original.source);
  assert.equal(original.image.width,128);
  assert.equal(other.map,unbound);
  assert.deepEqual([first.version,second.version],versions,'no shader recompile');
  assert.deepEqual(gltf.scene.children,objects,'do not change mesh or object IDs');
  for (const key of ['matrix','colorSpace','channel','rotation','flipY','anisotropy','wrapT']) {
    assert.deepEqual(second.map[key], transformed[key]);
  }
  assert.equal(targets.get(5).size,0,'no registry holding the replaced mip');
});

test('a partial upload failure leaves every original use and retry binding intact', () => {
  const {chunk,targets,original,transformed,first,second} = fixture();
  let calls = 0, disposed = 0;
  assert.throws(() => replaceStreamTextures(targets,chunk,{width:1024,height:256},texture => {
    texture.addEventListener('dispose', () => disposed++);
    if (++calls === 2) throw Error('context lost');
  }), /context lost/);
  assert.equal(disposed,2);
  assert.equal(first.map,original);
  assert.equal(second.map,transformed);
  assert.equal(targets.get(5).size,2);
  replaceStreamTextures(targets,chunk,{width:1024,height:256},() => {});
  assert.equal(second.map.image.width,1024);
});

test('a missing image receiver fails closed rather than claiming an empty zone is ready', () => {
  assert.throws(() => bindStreamTextures(fixture().gltf,[{images:[6]}]), /Missing school texture receiver/);
});

test('lighting proofs cover the bytes actually consumed and detect a stale release without a second fetch', async t => {
  const {createHash} = await import('node:crypto');
  const {createStreamLighting} = await import('../room-stream.js');
  const files = {'field.bin':'field bytes', 'atlas.png':'panel pixels', 'tiles.json':'{"max":2}'};
  const pins = Object.entries(files).map(([url,body]) => ({
    url, bytes:body.length, sha256:createHash('sha256').update(body).digest('hex'),
  }));
  const fetched = [];
  t.mock.method(globalThis,'fetch',async url => {
    fetched.push(url);
    return new Response(files[url]);
  });
  const inputs = createStreamLighting(new AbortController().signal);
  assert.equal(await (await inputs.request('field.bin')).text(), files['field.bin']);
  assert.equal((await inputs.metadata('tiles.json')).max, 2);
  assert.throws(() => inputs.validate(pins), /mismatch/);
  const pixels = await inputs.texture('atlas.png', {loadAsync: async src => {
    assert.ok(src.startsWith('blob:'));
    return 'ok';
  }});
  assert.equal(pixels,'ok');
  inputs.validate(pins);
  assert.throws(() => inputs.validate([{...pins[0], sha256:pins[1].sha256}]), /mismatch/);
  assert.equal(fetched.length,3);
});
