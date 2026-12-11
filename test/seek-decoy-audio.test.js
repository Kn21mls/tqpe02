import assert from 'node:assert/strict';
import test from 'node:test';
import {Vector3} from 'three';
import {findSeekDecoyCue} from '../seek-decoy-audio.js';

const node = (x, z, y = 0) => ({position:new Vector3(x,y,z), links:[]});
const link = (a,b) => {a.links.push(b);b.links.push(a);};
const arena = nodes => ({nearestNode: p => nodes.reduce((a,b) =>
  a.position.distanceToSquared(p) < b.position.distanceToSquared(p) ? a : b)});

test('Seek fake knock can reach around a short corner, but not through a door shut during its delay', () => {
  const west = node(-1, 0), left = node(-1,1.5), right = node(1,1.5), east = node(1,0);
  link(west,left); link(left,right); link(right,east);
  const ear=new Vector3(-1,1.2,0), knock=new Vector3(1,.35,0);
  let door = false;
  const audible = (a,b) => {
    if (a.x * b.x >= 0) return true;
    if (door) return false;
    const z = a.z + (b.z-a.z)*(-a.x)/(b.x-a.x);
    return z >= 1.4;
  };
  const cue = findSeekDecoyCue(arena([west,left,right,east]),ear,knock,audible);
  assert.deepEqual(cue, {position:[-1,.8,1.5], strength:.5});
  assert.notDeepEqual(cue.position, knock.toArray());
  door = true;
  assert.equal(findSeekDecoyCue(arena([west,left,right,east]),ear,knock,audible), null);
});

test('Seek rejects long and other-floor detours without interfering with direct nearby sound', () => {
  const ear=new Vector3(-1,1.2,0), knock=new Vector3(1,.35,0);
  for(const [height,depth] of [[0,8],[1.6,2]]){
    const west=node(-1,0), left=node(-1,depth,height), right=node(1,depth,height), east=node(1,0);
    link(west,left);link(left,right);link(right,east);
    const mask = (a,b) => a.x*b.x>=0 || (a.z >= depth && b.z >= depth);
    assert.equal(findSeekDecoyCue(arena([west,left,right,east]),ear,knock,mask),null);
  }
  assert.deepEqual(findSeekDecoyCue({},ear,knock,()=>true), {position:knock.toArray()});
  assert.equal(findSeekDecoyCue({},ear,new Vector3(15,.35,0),()=>true),null);
});
