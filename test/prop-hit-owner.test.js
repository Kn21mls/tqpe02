import test from 'node:test';
import assert from 'node:assert/strict';
import {indexPropHitOwners} from '../prop-hit-owner.js';

test('own baked fixture ownership keeps other faces of shared meshes and all ambiguous triangles solid', () => {
  const shared = {}, expandedSource = {}, untagged = {};
  const lookup=indexPropHitOwners([
    {id:'desk#a',parts:[
      {mesh:shared,instance:-1,vertices:new Set([0,1,2,12])},
      {mesh:expandedSource,instance:0},
    ]},
    {id:'desk#b',parts:[
      {mesh:shared,instance:-1,vertices:new Set([4,5,6,12])},
      {mesh:expandedSource,instance:1},
    ]},
  ]);
  assert.equal(lookup(shared,0,1,2),'desk#a');
  assert.equal(lookup(shared,4,5,6),'desk#b');
  assert.equal(lookup(shared,0,1,4),null);
  assert.equal(lookup(shared,0,1,8),null);
  assert.equal(lookup(shared,0,1,12),null,'ambiguous source vertex never disappears');
  assert.equal(lookup(untagged,0,1,2),null);
  assert.equal(lookup(expandedSource,0,1,2,0),'desk#a');
  assert.equal(lookup(expandedSource,0,1,2,1),'desk#b');
  assert.equal(lookup(expandedSource,0,1,2,2),null);
});

test('stable-id collision disables ownership filter for both pieces', () => {
  const a={}, b={};
  const lookup=indexPropHitOwners([
    {id:'same',parts:[{mesh:a,instance:-1,vertices:new Set([1,2,3])}]},
    {id:'same',parts:[{mesh:b,instance:-1,vertices:new Set([1,2,3])}]},
  ]);
  assert.equal(lookup(a,1,2,3),null);
  assert.equal(lookup(b,1,2,3),null);
});
