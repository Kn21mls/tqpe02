import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {MeshStandardMaterial, ShaderLib} from 'three';
import {fieldDigest,loadSchoolField,lightSchoolMaterial} from '../school-field.js';

test('a changed school and incomplete or corrupt downloads keep the original lighting',async()=>{
  let reads=0;
  assert.equal(await loadSchoolField('other',()=>{ reads++; }),null);
  assert.equal(reads,0);
  assert.equal(await loadSchoolField(fieldDigest,()=>new Response('wrong')),null);
  assert.equal(await loadSchoolField(fieldDigest,()=>new Response('',{status:404})),null);
});

test('same packed field lights different floors, with warm chandelier and cool locker lamps', async()=>{
  const texture = await loadSchoolField(fieldDigest,async path=>new Response(await readFile(new URL('../dist/'+path,import.meta.url))));
  const {data,width,height,depth}=texture.image;
  assert.deepEqual([width,height,depth],[256,192,24]);
  const at=(x,y,z)=>{const i=4*((y*2*height+z*2)*width+Math.floor(x/.55));return data.slice(i,i+4)};
  assert.ok(at(86,5,41)[0]>90);
  assert.ok(at(71,1,45)[1]>50);
  assert.notDeepEqual(at(86,5,41),at(86,1,41));
  const actor=new MeshStandardMaterial();
  lightSchoolMaterial(actor);
  lightSchoolMaterial(actor);
  const shader={...ShaderLib.standard, uniforms:{}};
  actor.onBeforeCompile(shader);
  assert.equal(shader.fragmentShader.match(/texture\(schoolIrradiance/g).length,1);
  assert.ok(shader.fragmentShader.indexOf('vec3 flux') < shader.fragmentShader.indexOf('float corridorDarkening'));
  assert.equal(shader.uniforms.schoolIrradiance.value,texture);
});
