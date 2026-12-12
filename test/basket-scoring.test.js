import assert from 'node:assert/strict';
import test from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';
import {crossedBasket} from '../basket-scoring.js';

test('a moving basketball is judged where it crosses the rim plane, not at the end of the Rapier step', async () => {
  await RAPIER.init();
  const world = new RAPIER.World({x:0, y:-9.81, z:0});
  world.timestep = 1 / 60;
  const rim = {x:0, y:2.65, z:0};
  function dropAt(position, velocity) {
    const ball = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(...position).setLinvel(...velocity).setCcdEnabled(true));
    world.createCollider(RAPIER.ColliderDesc.ball(.12).setMass(.62), ball);
    const previous = ball.translation();
    world.step();
    const current = ball.translation();
    world.removeRigidBody(ball);
    assert.ok(previous.y > rim.y && current.y < rim.y, 'one real step crosses from above');
    return {previous, current};
  }
  try {
    // Forward-moving shot enters the aperture and travels beyond it before
    // the integration step completes.
    let {previous, current} = dropAt([.02, 2.67, 0], [7, -4, 0]);
    assert.ok(current.x > .103);
    assert.equal(crossedBasket(previous, current, rim), true);
    // This ball enters the horizontal acceptance circle only after passing
    // below rim height; it did not go in from above.
    ({previous, current} = dropAt([.18, 2.662, 0], [-7, -4, 0]));
    assert.ok(current.x < .103);
    assert.equal(crossedBasket(previous, current, rim), false);
  } finally { world.free(); }
});

test('below-to-above and exact lateral boundary do not score', () => {
  const rim = {x:2, y:2.65, z:-3};
  assert.equal(crossedBasket({x:2,y:2.64,z:-3}, {x:2,y:2.70,z:-3}, rim), false);
  assert.equal(crossedBasket({x:2,y:2.66,z:-2.896}, {x:2,y:2.64,z:-2.896}, rim), false);
  assert.equal(crossedBasket({x:2,y:2.66,z:-3}, {x:2,y:2.65,z:-3}, rim), true);
});
