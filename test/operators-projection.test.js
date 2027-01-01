import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {Scene, PerspectiveCamera, Vector3} from 'three';
import {createOperatorsWorldReplay} from '../operators-world-replay.js';

const map = JSON.parse(await readFile(new URL('../dist/room-305/school-map.json', import.meta.url)));

test('review: all four manifest seats face the undistorted phone feed, cap redraws and restore render state', () => {
  for (const seat of map.operatorsReview.seats) {
    const scene = new Scene();
    const replay = createOperatorsWorldReplay(scene);
    const frame = {camera:[0,1.62,0,0,.1], at:80, actors:[], events:[], clipId:1, manifest:map.version};
    const old = {};
    let buffer = old;
    const renderer = {getRenderTarget:()=>buffer,setRenderTarget:t=>{buffer=t;}, autoClear:false,shadowMap:{autoUpdate:true},
      render(s,lens) {
        assert.equal(s,scene);
        assert.notEqual(buffer,old);
        assert.equal(buffer.width,320);
        assert.equal(buffer.height,160);
        assert.equal(lens.aspect,2);
        assert.equal(lens.fov,60);
        assert.equal(scene.children[0].visible,true);
        assert.equal(scene.children[1].visible,false,'no recursive screen');
      }};
    const live = new PerspectiveCamera(75,1.8);
    const draw=viewer=>{
      assert.equal(buffer,old);
      assert.equal(viewer.aspect,1.8);
      assert.equal(scene.children[0].visible,false,'actors remain inside the replay');
      assert.equal(scene.children[1].visible,true);
      assert.equal(viewer.position.y,seat.position[1]+.75);
      const center = new Vector3(...map.operatorsReview.screen.position).project(viewer);
      assert.ok(Math.abs(center.x)<1e-7 && Math.abs(center.y)<1e-7);
      assert.equal(scene.children[1].geometry.parameters.width / scene.children[1].geometry.parameters.height,2);
    };
    const render=(at, version=map.version, fn=draw)=>{
      replay.setFrame({...frame,at,manifest:version});
      return replay.project(renderer,replay.view(live),new Map(),map,seat.id,true,fn);
    };
    assert.equal(render(0,'different'),false);
    assert.equal(render(10),true);
    render(22);
    assert.equal(replay.projectedFrames,1);
    render(150);
    assert.equal(replay.projectedFrames,2);
    assert.throws(()=>render(320,map.version,()=>{throw Error('testing cleanup');}), /testing cleanup/);
    assert.equal(renderer.autoClear,false);
    assert.equal(renderer.shadowMap.autoUpdate,true);
    assert.equal(buffer,old);
    assert.equal(scene.children[1].visible,false);
    replay.setFrame(null);
    assert.equal(scene.children.length,1);
    replay.dispose();
    assert.equal(scene.children.length,0);
  }
});

test('each audience member can turn between takes without steering the tape or leaving their seat', () => {
  const scene = new Scene(), first = createOperatorsWorldReplay(scene), guest = createOperatorsWorldReplay(scene);
  const lens = new PerspectiveCamera(60, 2), seat = map.operatorsReview.seats[0];
  const axis = new Vector3().fromArray(map.operatorsReview.screen.position);
  function look(tape) {
    let direction;
    assert.ok(tape.project({},lens,undefined,map,seat.id,true,viewer=>{
      direction = axis.clone().project(viewer);
      assert.equal(viewer.position.x,seat.position[0]);
      assert.equal(viewer.position.y,seat.position[1]+.75);
      assert.equal(viewer.position.z,seat.position[2]);
    }));
    return direction;
  }
  const straight = look(first);
  first.turn(.23,-.12);
  const turned = look(first);
  assert.ok(Math.abs(turned.x) > .1 && Math.abs(turned.y) > .1);
  assert.deepEqual(look(guest),straight);
  first.setFrame(null);
  assert.deepEqual(look(first),turned);
  first.faceScreen();
  assert.deepEqual(look(first),straight);
  assert.equal(first.projectedFrames,0);
  assert.deepEqual(lens.rotation.toArray(),[0,0,0,'XYZ']);
  first.dispose();
  guest.dispose();
  assert.equal(scene.children.length,0);
});
