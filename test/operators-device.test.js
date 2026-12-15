import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Group, Scene, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {createStudentActor, studentModelURL} from '../student-model.js';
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

// Exercise the real snapshot → handset path without drawing the texture.
function phoneProbe(t, round) {
  const previous = globalThis.document;
  globalThis.document = {createElement: () => ({getContext: () => null})};
  const sounds = {a: [], b: []};
  const phones = Object.keys(sounds).map(self =>
    [self, createOperatorCamera(new Scene(), kind => sounds[self].push(kind))]);
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
    for (const [, phone] of phones) phone.dispose();
  });
  return {
    sounds,
    update(now, connected = true) {
      for (const [self, phone] of phones) {
        const snapshot = connected ? round.snapshot(self) : null;
        phone.update({snapshot, self, dt:.03, now, reduced:true});
      }
    },
  };
}

test('accepting a live take clicks once without a stop tone for the new holder', t => {
  const round = createOperatorsRound(['a','b'], 0, {visible:() => true});
  const {sounds, update} = phoneProbe(t, round);
  function pose(at) {
    round.pose('a', [0,1.62,0,0,0], at);
    round.pose('b', [0,1.62,-2,0,0], at);
    round.tick(at);
  }
  pose(0);
  update(0);
  assert.ok(round.command('a','record',10));
  update(10);
  pose(260);
  pose(600);
  assert.ok(round.command('a','offer',610,'b'));
  update(610);
  assert.deepEqual(sounds, {a:['start'], b:[]});
  assert.ok(round.command('b','accept',630));
  update(630);
  update(660);
  assert.equal(round.snapshot('b').takeCount, 1);
  assert.deepEqual(sounds, {a:['start'], b:['click']});
  assert.ok(round.command('b','record',700));
  update(700);
  pose(930);
  pose(1240);
  assert.ok(round.command('b','stop',1250));
  update(1250);
  update(1280);
  assert.deepEqual(sounds, {a:['start'], b:['click','start','stop']});
});

test('resuming on an already recording snapshot is silent until a real change', t => {
  const round = createOperatorsRound(['a','b'], 0);
  round.pose('a', [0,1.62,0,0,0], 0);
  assert.ok(round.command('a','record',0));
  const {sounds, update} = phoneProbe(t, round);
  update(20);
  update(40, false);
  round.tick(210);
  update(210);
  update(240);
  assert.deepEqual(sounds, {a:[], b:[]});
  assert.ok(round.command('a','stop',610));
  update(610);
  assert.deepEqual(sounds, {a:['stop'], b:[]});
});


test('the shipped sleeve ends reach the handset and release to normal animation', async () => {
  const bytes = await readFile(new URL('../dist/' + studentModelURL, import.meta.url));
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
