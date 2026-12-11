import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry, Mesh, MeshBasicMaterial, Raycaster, Vector3} from 'three';
import {connectSpatialVoice, createSchoolReverb, setListenerPose, spatialRange, worldSoundSource} from '../audio-spatial.js';

function audio() {
  const param = () => ({value: 0, calls: [], setValueAtTime(value, time) { this.value = value; this.calls.push([value, time]); },
    setTargetAtTime(value, time, factor) { this.value = value; this.calls.push([value, time, factor]); }});
  const node = extra => ({connections: [], ...extra, connect(target) { this.connections.push(target); return target; }});
  const xyz = prefix => Object.fromEntries(['X','Y','Z'].map(v => [prefix + v, param()]));
  const ctx = {currentTime: 4, sampleRate: 1000, listener: {...xyz('forward'), ...xyz('position')},
    createBiquadFilter: () => node({frequency: param()}), createPanner: () => node(xyz('position')),
    createGain: () => node({gain: param()}), createConvolver: () => node(),
    createBuffer(channels, frames) {
      const data = Array.from({length: channels}, () => new Float32Array(frames));
      return {numberOfChannels: channels, getChannelData: index => data[index]};
    }};
  return {ctx, node};
}

test('updates world listener and a bounded spatial voice in Three coordinate order', () => {
  const {ctx, node} = audio();
  const position = {x: 2, y: 3, z: 4}, forward = {x: 0, y: 0, z: -1};
  setListenerPose(ctx, position, forward);
  assert.deepEqual(ctx.listener.positionY.calls, [[3, 4]]);
  assert.deepEqual(ctx.listener.forwardZ.calls, [[-1, 4]]);
  const source = node(), bus = node(), reverb = node(), nodes = [source];
  connectSpatialVoice(ctx, source, bus, reverb, position, false, nodes);
  assert.equal(nodes.length, 2);
  const panner = nodes[1];
  assert.equal(panner.positionZ.value, 4);
  assert.equal(panner.distanceModel, 'linear');
  assert.equal(panner.maxDistance, spatialRange);
  assert.deepEqual(source.connections, [panner]);
  assert.deepEqual(panner.connections, [bus, reverb]);
});

test('occluded voices add a low-pass before the panner and wet mix has two zones', () => {
  const {ctx, node} = audio(), bus = node(), source = node(), nodes = [source];
  const reverb = createSchoolReverb(ctx, bus, false);
  const gain = reverb.input.connections[0];
  assert.deepEqual(gain.connections, [bus]);
  assert.equal(gain.gain.value, .08);
  assert.ok(reverb.input.buffer.getChannelData(0)[13]);
  reverb.setEnclosed(true);
  assert.deepEqual(gain.gain.calls, [[.24, 4, .16]]);
  connectSpatialVoice(ctx, source, bus, reverb.input, {x: 0, y: 1, z: -4}, true, nodes);
  assert.equal(nodes.length, 3);
  const filter = nodes[1], panner = nodes[2];
  assert.equal(filter.type, 'lowpass');
  assert.equal(filter.frequency.value, 780);
  assert.deepEqual(source.connections, [filter]);
  assert.deepEqual(filter.connections, [panner]);
  assert.deepEqual(panner.connections, [bus, reverb.input]);
});


test('world sound checks three-dimensional range and follows moving occluder geometry', () => {
  const door = new Mesh(new BoxGeometry(2, 3, .1), new MeshBasicMaterial());
  door.position.set(0, 1.5, -3);
  door.updateMatrixWorld();
  const sight = new Raycaster(), vector = new Vector3();
  const hit = (from, direction, distance) => {
    sight.set(from, direction);
    sight.far = distance;
    return sight.intersectObject(door)[0];
  };
  const listener = new Vector3(0, 1.6, 0);
  const point = new Vector3(0, 1.1, -6);
  assert.deepEqual(worldSoundSource(listener, point, vector, hit, 20), {point, blocked: true});
  door.rotation.y = Math.PI / 2;
  door.position.x = 1;
  door.updateMatrixWorld();
  assert.deepEqual(worldSoundSource(listener, point, vector, hit, 20), {point, blocked: false});
  assert.equal(worldSoundSource(listener, new Vector3(0, 21.8, 0), vector, hit, 20), null);
  door.geometry.dispose();
  door.material.dispose();
});
