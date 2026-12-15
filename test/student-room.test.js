import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {Group} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {createRoomHub} from '../room-hub.js';
import {createRoomMessageHandler} from '../room-socket.js';
import {compactSnapshots, createSnapshotReader, poseCrouched} from '../room-snapshots.js';
import {createOperatorsRoomRules} from '../room-operators.js';
import {createRemoteStudents} from '../remote-students.js';
import {createStudentBody} from '../student-body.js';
import {studentModelURL} from '../student-model.js';

test('two in-memory room clients see full peers and only their own masked body', async t => {
  const bytes = await readFile(new URL('../dist/' + studentModelURL, import.meta.url));
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(Uint8Array.from(bytes).buffer, '');
  let time = 10000;
  const now = () => time;
  const version = 'a'.repeat(64);
  const operators = createOperatorsRoomRules({
    visible: () => true, cameraPose: ([x, y, z, yaw]) => [x, y + 1.62, z, yaw],
  });
  const hub = createRoomHub({mapVersion: version, modes: {operators}, now});
  function join(code) {
    const scene = new Group(), remotes = createRemoteStudents(scene, null, gltf);
    const local = createStudentBody(gltf), read = createSnapshotReader();
    let welcome;
    const socket = {
      readyState: 1, bufferedAmount: 0, close: () => assert.fail('unexpected disconnect'),
      send(text) {
        const msg = JSON.parse(text);
        assert.notEqual(msg.type, 'error', msg.error);
        if (msg.type === 'welcome') welcome = msg;
        if (msg.type === 'snapshot') {
          assert.equal(msg.format, compactSnapshots);
          const view = read(msg);
          remotes.sync(view.players, welcome.id, view.serverTime, time, view.game.round);
        }
      },
    };
    const handle = createRoomMessageHandler(hub, socket, now);
    const send = msg => handle(JSON.stringify(msg));
    send({type: 'enter', version, mode: 'operators', format: compactSnapshots, code});
    t.after(() => { remotes.dispose(); local.dispose(); });
    return {send, scene, local, remotes, ...welcome};
  }
  const host = join(), guest = join(host.code);
  host.send({type: 'start'});
  for (let i = 0; i < 32; i++) {
    time += 50;
    host.send({type: 'pose', pose: [0, 0, -i * .11, 0], body: 0});
    guest.send({type: 'pose', pose: [1, 0, 0, 0], body: poseCrouched});
    hub.tick();
    for (const client of [host, guest]) client.remotes.update(.05, time);
  }
  for (const [self, peer, clip] of [[host, guest, 'crouch_idle'], [guest, host, 'walk']]) {
    const actors = self.remotes.review();
    assert.equal(actors.length, 1);
    assert.equal(actors[0].id, peer.id);
    assert.equal(actors[0].clip, clip);
    for (const [root, visible] of [[self.local.root, false], [self.scene, true]]) {
      const parts = [];
      root.traverse(m => {
        if (m.isSkinnedMesh && ['face', 'hair', 'features'].includes(m.material.name)) {
          assert.equal(m.visible, visible);
          parts.push(m.material.name);
        }
      });
      assert.deepEqual(parts.sort(), ['face', 'features', 'hair']);
    }
  }
});
