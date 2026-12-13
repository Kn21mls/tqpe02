import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Group, Scene, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {createStudentActor} from '../student-model.js';
import {createOperatorCamera, deviceWrist} from '../operator-camera.js';
import {lensContains, finderProfile} from '../operator-device.js';
import {createOperatorsRound} from '../operators-round.js';

test('a phone scores inside the shared sight cone and optical rectangle, not outside the vertical crop', () => {
  assert.equal(lensContains([0,0,0,0,0], [0, 0, -2]), true);
  assert.equal(lensContains([0,0,0,0,0], [0, 1.3, -2]), false, '33° is in the cone, outside the 30° half-height');
  assert.equal(lensContains([0,0,0,0,.28], [0, 1.3, -2]), true, 'pitch moves the optical frame');
  assert.equal(lensContains([0,0,0,Math.PI/2,0], [-2, 0, 0]), true);
  assert.equal(lensContains([0,0,0,0,0], [0, 0, 2]), false);
  assert.deepEqual(finderProfile('potato',true,false,true),{width:320,fps:15});
  assert.deepEqual(finderProfile('high',false,true,true),{width:320,fps:9});
  assert.deepEqual(finderProfile('high',false,false,false),{width:384,fps:12});
});

test('only the owner can animate the device; filming, consent and restart remain authoritative', () => {
  const start=1000;
  const round=createOperatorsRound(['a','b'],start,{visible:()=>true});
  round.pose('a',[0,1.62,0,0,.2],start);
  round.pose('b',[0,1.62,-1.6,0],start);
  assert.equal(round.command('b','device',start,'raised'),false);
  assert.equal(round.command('a','device',start,'floating'),false);
  assert.equal(round.command('a','device',start,'stowed'),true);
  assert.equal(round.snapshot('b').device,'stowed');
  assert.equal(round.snapshot('b').lensPitch,0);
  assert.equal(round.command('a','record',start),true);
  assert.equal(round.snapshot('b').device,'raised');
  assert.equal(round.snapshot('b').lensPitch,.2);
  assert.equal(round.command('a','device',start,'stowed'),false);
  round.pose('a',[0,1.62,0,0,.2],start+250);
  round.pose('b',[0,1.62,-1.6,0],start+250);
  round.tick(start+250);
  round.pose('a',[0,1.62,0,0,.2],start+520);
  round.pose('b',[0,1.62,-1.6,0],start+520);
  assert.equal(round.command('a','offer',start+520,'b'),true);
  assert.equal(round.snapshot('a').passing,true);
  assert.equal(round.command('b','accept',start+560),true);
  assert.equal(round.snapshot('a').holder,'b');
  assert.equal(round.snapshot('a').device,'held');
  assert.equal(round.snapshot('a').passing,false);
  assert.equal(round.snapshot('a').recording,null);
  assert.equal(round.snapshot('a').takeCount,1);
  assert.equal(round.command('a','device',start+570,'raised'),false);
  const revived=createOperatorsRound(['a','b'],start,{archive:round.checkpoint()});
  assert.equal(revived.snapshot('a').device,'stowed','no phantom holder after restart');
  assert.equal(revived.snapshot('a').holder,null);
  assert.equal(revived.snapshot('a').takeCount,1,'sealed clip survives restart');
});


test('the shipped v2 sleeve ends reach the handset and release to normal animation', async () => {
  const bytes = await readFile(new URL('../dist/characters/student-v2.glb', import.meta.url));
  const model = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const avatar = createStudentActor(model), scene = new Scene(), body = new Group();
  body.add(avatar.root);
  body.position.set(3,5,-2);
  body.rotation.y = 1.3;
  scene.add(body);
  const camera = createOperatorCamera(scene, () => {});
  const hands = [];
  avatar.root.traverse(object => { if (object.isBone && /^hand[._]?[RL]$/.test(object.name)) hands.push(object); });
  assert.equal(hands.length,2);
  const before = hands.map(hand => hand.scale.clone());
  for (const crouched of [false,true]) for (const device of ['held','raised']) for (const lensPitch of [-.65,0,.65]) {
    avatar.update(.6,{crouched});
    const args = {
      snapshot:{phase:'filming',holder:'a',device,lensPitch}, self:'b',
      actor:{model:avatar,root:body,crouched}, reduced:true, dt:.05, now:1000,
    };
    assert.equal(camera.update(args),true);
    assert.equal(camera.debug().remote,true);
    const handset = scene.children[1];
    for (const hand of hands) {
      const anchor = new Vector3(...deviceWrist);
      if (hand.name.endsWith('R')) anchor.x *= -1;
      assert.ok(hand.getWorldPosition(new Vector3()).distanceTo(handset.localToWorld(anchor)) < .006);
      assert.ok(hand.scale.length() < .03,'mitten vertices yield to visible phone fingers');
    }
    const holdingPosition = handset.position.clone();
    avatar.update(.08,{crouched});
    assert.equal(camera.update({...args,snapshot:{...args.snapshot,passing:true}}),true);
    assert.ok(handset.position.y < holdingPosition.y - .02,'presenting lowers the phone without transferring it');
    for (const hand of hands) {
      const anchor = new Vector3(...deviceWrist);
      if (hand.name.endsWith('R')) anchor.x *= -1;
      assert.ok(hand.getWorldPosition(new Vector3()).distanceTo(handset.localToWorld(anchor)) < .006,
        'both remote hands keep contact throughout the consent pose');
    }
    avatar.update(.08,{crouched});
    assert.equal(camera.update(args),true);
    assert.ok(handset.position.distanceTo(holdingPosition) < 1e-6,'an expired offer restores the old pose');
    avatar.update(.08,{crouched});
    assert.equal(camera.update({...args,snapshot:{...args.snapshot,device:'stowed'}}),false);
    assert.equal(camera.debug().remote,false);
    hands.forEach((hand,i) => assert.ok(hand.scale.equals(before[i]),'the next animation restores ordinary hands'));
  }
  camera.dispose();
  assert.deepEqual(scene.children,[body]);
  avatar.dispose();
});
