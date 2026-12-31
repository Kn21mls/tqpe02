import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import {currentRoomMap, roomUsesCurrentMap, selectRoomMap, v108RoomMap} from '../room-map-version.js';
import {roomSocketURL} from '../room-service.js';

const listingURL = 'https://rooms.example.test/rooms';
const service = {kind:'online', listingURL, socketURL:'wss://rooms.example.test/socket'};
const legacy = 'a'.repeat(64);
const code = 'ABCDE00000';
const request = (data, check = () => {}) => async (url, init) => {
  check(url, init);
  return new Response(JSON.stringify(data));
};

test('negotiated version is pinned to the currently published RC07 manifest', async () => {
  const map = JSON.parse(await readFile(new URL('../dist/room-305/school-map.json',import.meta.url), 'utf8'));
  assert.equal(currentRoomMap,map.version);
});

test('new rooms prefer v108 and active invitations retain their original map', async () => {
  const map = JSON.parse(await readFile(new URL('../dist/room-305/school-v108.json', import.meta.url)));
  const versions = {mapVersions:[legacy, currentRoomMap, v108RoomMap]};
  assert.equal(v108RoomMap, map.version);
  assert.equal(await selectRoomMap(service, null, request(versions)), 'v108');
  for (const [roomMapVersion, expected] of [[legacy, 'legacy'], [currentRoomMap, 'rc07'], [v108RoomMap, 'v108']]) {
    assert.equal(await selectRoomMap(service, code, request({...versions, roomMapVersion})), expected);
  }
});

test('new rooms opt into RC07 only after the configured service advertises it', async () => {
  assert.equal(await roomUsesCurrentMap(service,null,request({operators:1, mapVersion:legacy, mapVersions:[legacy,currentRoomMap]}, (url, init) => {
    assert.equal(url.href,listingURL+'?capabilities=1');
    assert.equal(init.credentials,'omit');
  })),true);
  assert.equal(await roomUsesCurrentMap(service,null,request({operators:1})),false);
  assert.equal(await roomUsesCurrentMap(service,null, async () => {throw Error('offline');}),false);
});

test('one dropped answer on a slow line does not send players to the original map', async () => {
  let asked = 0;
  const flaky = async () => {
    if (++asked === 1) throw new DOMException('timed out', 'TimeoutError');
    return new Response(JSON.stringify({mapVersions:[legacy,currentRoomMap], roomMapVersion:currentRoomMap}));
  };
  assert.equal(await roomUsesCurrentMap(service,code,flaky),true);
  assert.equal(asked,2);
  asked = 0;
  assert.equal(await roomUsesCurrentMap(service,null, async () => {asked++; throw Error('offline');}),false);
  assert.equal(asked,2);
});

test('invites retain the room pin even after new rooms start on RC07', async () => {
  const data = {mapVersions:[legacy,currentRoomMap], roomMapVersion:legacy};
  assert.equal(await roomUsesCurrentMap(service,code,request(data, url=>assert.equal(url.searchParams.get('room'),code))),false);
  assert.equal(await roomUsesCurrentMap(service,code,request({...data,roomMapVersion:null})),false);
  assert.equal(await roomUsesCurrentMap(service,code,request({...data,roomMapVersion:currentRoomMap})),true);
});

test('only explicit pinned online rooms include the chosen socket map', () => {
  assert.equal(roomSocketURL(service,null,{mapVersion:currentRoomMap}).searchParams.get('mapVersion'),currentRoomMap);
  assert.equal(roomSocketURL(service,code,{mapVersion:currentRoomMap}).searchParams.get('room'),code);
  assert.equal(roomSocketURL(service,code,{mapVersion:'wrong'}).searchParams.has('mapVersion'),false);
  assert.equal(roomSocketURL({...service,kind:'lan'},code,{mapVersion:currentRoomMap}).searchParams.has('mapVersion'),false);
});
