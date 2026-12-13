import assert from 'node:assert/strict';
import test from 'node:test';
import {gripAccess} from '../grip-access.js';

const aim = {id:'sofa',heavy:true};
const room = {grip2:true, items:[{id:'sofa',state:'push',owner:'driver',grips:[{id:'driver'}]}]};

test('only an accepted visible heavy grip can invite another player', () => {
  assert.equal(gripAccess(aim, room, 'peer'), 'help');
  assert.equal(gripAccess({...aim,remote:true}, room, 'peer'), 'help');
  assert.equal(gripAccess(aim, undefined), 'free');
  assert.equal(gripAccess({...aim,id:'desk'},room,'peer'), 'free');
  assert.equal(gripAccess({...aim,heavy:false},room,'peer'), 'busy');
  assert.equal(gripAccess(aim,{...room,grip2:undefined},'peer'),'busy');
  assert.equal(gripAccess({...aim,remote:true},{grip2:true},'peer'),'busy');
  for (const ids of [null, [], ['driver','guest','third'], ['driver','peer']]) {
    const game = {grip2:true, items:[{...room.items[0],grips:ids?.map(id=>({id}))}]};
    assert.equal(gripAccess(aim,game,'peer'),'busy');
  }
});
