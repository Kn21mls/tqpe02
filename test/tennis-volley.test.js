import test from 'node:test';
import assert from 'node:assert/strict';
import {createTennisVolley, tennisVolleyEnabled} from '../tennis-volley.js';
import {createWallTennis} from '../wall-tennis.js';

test('clean catches are opt-in, never inherit a launch, and reset separately from the ordinary rally', () => {
  const drill = createTennisVolley(), stats = [];
  const tennis = createWallTennis(status => stats.push(status), drill.observe);
  assert.equal(tennisVolleyEnabled(''),false);
  assert.equal(tennisVolleyEnabled('?tennisVolley=1'),true);
  tennis.select();
  tennis.launch();
  drill.start();
  tennis.impact('wall');
  tennis.retrieve();
  assert.deepEqual(drill.state(), {phase:'running',catches:0});
  assert.equal(stats.at(-1).streak,1);

  const hit = () => { tennis.launch(); tennis.impact('wall'); };
  hit(); tennis.retrieve();
  assert.deepEqual(drill.state(), {phase:'running',catches:1});
  hit(); tennis.noteFloor(); tennis.retrieve();
  assert.equal(stats.at(-1).streak,3,'ordinary tennis score keeps the bounced return');
  assert.deepEqual(drill.state(), {phase:'running',catches:0});
  hit(); tennis.retrieve();
  hit(); tennis.impact('ground'); tennis.retrieve();
  assert.equal(stats.at(-1).streak,5,'the ordinary challenge accepts one floor bounce');
  assert.equal(drill.state().catches,0);
  hit(); tennis.retrieve();
  hit(); tennis.tick(8); tennis.retrieve();
  assert.equal(drill.state().catches,0,'timed-out ball resets clean rhythm');
  hit(); tennis.retrieve();
  tennis.select();
  assert.equal(drill.state().catches,0,'re-equipping is not a clean catch');
  for(let i=0;i<3;i++) { hit(); tennis.retrieve(); }
  assert.deepEqual(drill.state(),{phase:'completed',catches:3});
  drill.cancel();
  assert.deepEqual(drill.state(),{phase:'idle',catches:0});
});

test('clean-only support detects real furniture and soft floors but not sensors or the player', async () => {
  const {default:R} = await import('@dimforge/rapier3d-compat');
  const {tennisHasSupport} = await import('../tennis-support.js');
  await R.init();
  const radius = .0335;
  for (const kind of ['furniture','soft','sensor','player','wall','ceiling']) {
    const world = new R.World({x:0,y:-9.81,z:0});
    try {
      const ball = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0,.075,0)
        .setLinvel(0,-.45,0).setCcdEnabled(true));
      const ballShape = world.createCollider(R.ColliderDesc.ball(radius).setMass(.058).setRestitution(0),ball);
      const support = world.createRigidBody(kind === 'furniture'
        ? R.RigidBodyDesc.kinematicPositionBased().setTranslation(0,-.08,0)
        : R.RigidBodyDesc.fixed());
      const descriptor = kind === 'wall' ? R.ColliderDesc.cuboid(.025,1,1).setTranslation(.064,0,0)
        : kind === 'ceiling' ? R.ColliderDesc.cuboid(1,.025,1).setTranslation(0,.135,0)
          : R.ColliderDesc.cuboid(1,.08,1).setTranslation(0,kind === 'furniture' ? 0 : -.08,0);
      world.createCollider(descriptor.setSensor(kind === 'sensor').setRestitution(0),support);
      let touched = false;
      for (let i=0;i<35;i++) {
        world.step();
        touched ||= tennisHasSupport(world,ball,ballShape,kind === 'player' ? support : undefined,radius);
      }
      assert.equal(touched,kind === 'furniture' || kind === 'soft',kind);
    } finally { world.free(); }
  }
});
