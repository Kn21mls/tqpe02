import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {loadMapCollision} from './check_map_geometry.js';
import {localGroundRoom} from '../local-ground-audio.js';

const dist = new URL('../dist/',import.meta.url);
const map = JSON.parse(await readFile(new URL('school-map.json',dist),'utf8'));
const geometry = await readFile(new URL(map.geometry.url,dist));
assert.equal(createHash('sha256').update(geometry).digest('hex'),map.geometry.sha256);
const {hit}=await loadMapCollision(geometry,{extended:true});
const directions=[new Vector3(1,0,0),new Vector3(0,0,1),new Vector3(-1,0,0),new Vector3(0,0,-1)];
const diagonalDirections=[new Vector3(1,0,1),new Vector3(-1,0,1),new Vector3(-1,0,-1),new Vector3(1,0,-1)].map(v=>v.normalize());
const anchors=[
  ['diagonal locker corridor',[86.09,5.20,41.19],false,true],
  ['classroom',[82,5.18,30],true,false],
  ['open hall',[71.35,5.19,30.45],false,false],
];
// Include sightlines where all four cardinal rays hit each locker bank;
// their diagonal rays down the corridor are the essential correction.
for(const w of [91,93,95,97,99,101]) {
  const s=-31.75;
  anchors.push(['locker axis '+w,[(w-s)/Math.SQRT2,5.2,(w+s)/Math.SQRT2],false,true]);
}
for (const [name,position,expected,expectedStock] of anchors) {
  const eye = new Vector3(...position);
  const cast = (dirs,reach)=>dirs.map(dir=>hit(eye,dir,reach));
  const stock = cast(directions,3.8).filter(Boolean).length>=3;
  const cardinal = cast(directions,6.8);
  let diagonals = [];
  const actual=localGroundRoom(cardinal,()=> diagonals=cast(diagonalDirections,6.8));
  assert.equal(stock,expectedStock,name+' stock');
  assert.equal(actual,expected,name+' local');
  console.log(JSON.stringify({name,position,stock,local:actual,
    cardinal:cardinal.map(h=>h?.distance??null),diagonal:diagonals.map(h=>h?.distance??null)}));
}
