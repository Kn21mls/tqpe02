import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial} from 'three';
import {createSurfaceFinish, makeSurfaceFinishTile, surfaceFinishAllowed,
  surfaceFinishProfile, surfaceFinishSize} from '../surface-finish.js';

test('quality controls all modes and locker finishes preserve the inner lining',()=>{
  assert.deepEqual(['potato','adaptive','low','medium','high'].map(surfaceFinishAllowed),[false,false,false,true,true]);
  assert.deepEqual(['locker_door','locker_door_2','locker_inside'].map(surfaceFinishProfile),['lacquer','lacquer',null]);
});

test('only exact known school finish families are selected, not glass or displays', () => {
  assert.deepEqual(['floor_f1','85 · Серый гранит • полировка','wall_class','ceiling_diag',
    'desk_laminate.001','door_oak','hall_maple','V54 • Нержавейка поручней'].map(surfaceFinishProfile),
    ['glaze','glaze','lime','fiber','oak','oak','maple','brushed']);
  assert.deepEqual(['floor_fake','door_oak_copy','door_glass','rail_glass','glass',
    'led_panel','tv_screen','room_class','77 · Молочная глазурь'].map(surfaceFinishProfile),Array(9).fill(null));
});

test('one deterministic tile with unique centered fields and bounded storage', () => {
  const tile=makeSurfaceFinishTile();
  assert.deepEqual(tile,makeSurfaceFinishTile());
  assert.equal(tile.byteLength,65536);
  for(let channel=0;channel<4;channel++) {
    const values=[];
    for(let i=channel;i<tile.length;i+=4) values.push(tile[i]);
    assert.ok(new Set(values).size > 70);
    const mean=values.reduce((sum,n)=>sum+n,0)/values.length;
    assert.ok(Math.abs(mean-127.5)<4,`linear neutral finish channel ${channel}`);
    const at=(x,y)=>tile[4*(x+surfaceFinishSize*y)+channel];
    let edge=0, normal=0;
    for(let p=0;p<surfaceFinishSize;p++) {
      edge+=Math.abs(at(0,p)-at(surfaceFinishSize-1,p))+Math.abs(at(p,0)-at(p,surfaceFinishSize-1));
      normal+=Math.abs(at(0,p)-at(1,p))+Math.abs(at(p,0)-at(p,1))+
        Math.abs(at(surfaceFinishSize-1,p)-at(surfaceFinishSize-2,p))+Math.abs(at(p,surfaceFinishSize-1)-at(p,surfaceFinishSize-2));
    }
    assert.ok(edge < normal*.85,`no visible repeated boundary in channel ${channel}`);
  }
});

test('composes with existing bake hook on shared opaque materials; no material, geometry or authored texture replacement', () => {
  const model=new Group(), geometry=new BoxGeometry();
  const wood=new MeshStandardMaterial({name:'desk_laminate',roughness:.43});
  const wall=new MeshStandardMaterial({name:'wall_class',roughness:.81});
  const glass=new MeshPhysicalMaterial({name:'door_glass',transmission:.66});
  const pretendGlass=new MeshPhysicalMaterial({name:'wall_int',transmission:.6});
  const originalCompile=glass.onBeforeCompile, originalTransmission=pretendGlass.onBeforeCompile;
  wood.customProgramCacheKey=()=> 'bake';
  wood.onBeforeCompile=shader=>{shader.uniforms.stockBake={value:3};};
  for (const m of [wood,wall,wood,glass,pretendGlass]) model.add(new Mesh(geometry,m));
  const lab=createSurfaceFinish(model);
  assert.deepEqual(lab.counts,{oak:1,lime:1});
  assert.equal(wood.customProgramCacheKey(),'bake');
  lab.setEnabled(true);
  assert.equal(wood.roughness,.43);
  assert.equal(glass.onBeforeCompile,originalCompile);
  assert.equal(pretendGlass.onBeforeCompile,originalTransmission);
  assert.deepEqual(model.children.map(n=>n.material),[wood,wall,wood,glass,pretendGlass]);
  assert.ok(model.children.every(n=>n.geometry===geometry));
  const shader=()=>({uniforms:{},vertexShader:'#include <project_vertex>',fragmentShader:'#include <roughnessmap_fragment>\n#include <normal_fragment_maps>'});
  const a=shader(), b=shader();
  wood.onBeforeCompile(a);
  wall.onBeforeCompile(b);
  assert.equal(a.uniforms.stockBake.value,3);
  assert.equal(a.uniforms.nisFinishTile.value,b.uniforms.nisFinishTile.value);
  assert.equal(a.uniforms.nisFinishTile.value.image.width,surfaceFinishSize);
  assert.equal(a.uniforms.nisFinishTile.value.generateMipmaps,true);
  assert.equal(wood.customProgramCacheKey(),'bake-finish-v2-oak');
  assert.equal(a.fragmentShader.match(/textureGrad\(nisFinishTile/g)?.length,1);
  lab.setEnabled(false);
  const stock = shader();
  wood.onBeforeCompile(stock);
  assert.equal(wood.customProgramCacheKey(),'bake');
  assert.equal(stock.uniforms.stockBake.value,3);
  assert.equal(stock.uniforms.nisFinishTile,undefined);
});

test('RC07 adds local, higher-resolution detail for opaque Oral hall materials only',()=>{
  const model = new Group();
  const materials = ['Oral • Керамогранит','Oral • Медовый дуб','Oral • Экокожа • овсяная','Oral • Экран'].map(name => new MeshStandardMaterial({name}));
  for (const material of materials) model.add(new Mesh(new BoxGeometry(), material));
  assert.deepEqual(createSurfaceFinish(model).counts,{});
  const active = createSurfaceFinish(model,{rc07:true});
  assert.equal(active.bytes,256*256*4);
  assert.deepEqual(active.counts,{glaze:1,oak:1,fiber:1});
  assert.equal(surfaceFinishProfile('Oral • Экран',true),null);
});
