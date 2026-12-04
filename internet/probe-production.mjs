import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import WebSocket from 'ws';

const {version} = JSON.parse(await readFile('internet/assets/pin.json', 'utf8'));
const {socketURL} = JSON.parse(await readFile('dist/room-service.json', 'utf8'));
const origins = ['https://nisfiles.vercel.app', 'https://tqpe02.vercel.app'];

async function join(origin, sockets, code) {
  const url = new URL(socketURL);
  if (code) url.searchParams.set('room', code);
  const socket = new WebSocket(url, {origin, handshakeTimeout: 15000});
  sockets.push(socket);
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => socket.close(), 22000);
    function fail(error) { clearTimeout(timeout); reject(error); }
    socket.once('error', fail);
    socket.once('close', () => fail(new Error('Room socket closed before welcome')));
    socket.once('open', () => socket.send(JSON.stringify({type:'enter', version, code, mode:'hunt'})));
    socket.on('message', data => {
      const frame = JSON.parse(data);
      if (frame.type === 'error') fail(new Error(frame.error));
      if (frame.type === 'welcome') { clearTimeout(timeout); resolve(frame); }
    });
  });
}

for (let attempt = 1; ; attempt++) {
  const sockets = [];
  try {
    const owner = await join(origins[0], sockets);
    const guest = await join(origins[1], sockets, owner.code);
    assert.equal(guest.code, owner.code);
    assert.notEqual(guest.id, owner.id);
    console.log('Production Worker admitted a host and a guest from the two public site origins.');
    break;
  } catch (error) {
    if (attempt === 3) throw error;
    console.log('Waiting for the new Worker deployment to become available.');
  } finally {
    for (const socket of sockets) {
      if (socket.readyState === WebSocket.OPEN) socket.send('{"type":"leave"}');
      socket.close();
    }
  }
  await wait(5000);
}
