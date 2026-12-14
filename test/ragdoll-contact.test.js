import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Vector3} from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {createRagdollContact} from '../ragdoll-contact.js';
import {createSchoolPhysics, preparePhysics} from '../school-physics.js';

test('Rapier support impulse must slow a falling core, not a sensor, limb, moving prop, wall or empty air', async () => {
  await preparePhysics();
  for (const obstacle of ['floor-first','floor-last','empty','sensor','dynamic','wall','joint','settled']) {
    const world = new RAPIER.World({x:0,y:-9.81,z:0});
    try {
      const terrain = () => {
        if (obstacle === 'wall') {
          world.createCollider(RAPIER.ColliderDesc.cuboid(.08,2,2).setTranslation(.45,0,0));
        } else if (obstacle !== 'empty' && obstacle !== 'joint') {
          const shape = RAPIER.ColliderDesc.cuboid(2,.08,2).setSensor(obstacle === 'sensor');
          if (obstacle === 'dynamic') {
            const prop = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0,-.08,0).setGravityScale(0));
            world.createCollider(shape.setMass(120),prop);
          } else world.createCollider(shape.setTranslation(0,-.08,0));
        }
      };
      if (obstacle === 'floor-first' || obstacle === 'settled') terrain();
      const core = y => {
        const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(0,y,0).setLinvel(obstacle === 'wall' ? 5 : 0, obstacle === 'settled' ? 0 : -2,0).setCcdEnabled(true));
        const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(.16,.09,.10).setMass(11),body);
        return {body, collider};
      };
      const pelvis = core(obstacle === 'settled' ? .09 : .68);
      const torso = core(obstacle === 'settled' ? .27 : .90);
      if (obstacle === 'joint') {
        world.createImpulseJoint(RAPIER.JointData.spherical({x:0,y:.09,z:0},{x:0,y:-.13,z:0}),pelvis.body,torso.body,true);
        torso.body.applyImpulse({x:0,y:-22,z:0},true);
      }
      if (obstacle !== 'floor-first' && obstacle !== 'settled') terrain();
      const hits = [];
      const probe = createRagdollContact(world,new Map([['pelvis',pelvis],['torso',torso]]), strength => {
        hits.push(strength);
        assert.ok(strength > 0 && strength <= 1);
        assert.ok(pelvis.body.translation().y <= .102, 'the solver contact occurs at support, not mid-flight');
      });
      for (let i=0;i<150;i++) {
        probe.beforeStep(world.timestep);
        world.step();
        probe.afterStep();
      }
      assert.equal(hits.length,Number(obstacle.startsWith('floor')),obstacle);
    } finally { world.free(); }
  }
});

test('the real school sandbox emits one landing cue for a fresh local fall, never for restoring, carrying or stopping early', async () => {
  await preparePhysics();
  for (const mode of ['fresh','restore','carry','early-stand','slow-render']) {
    const floor = new Mesh(new BoxGeometry(10,.2,10),new MeshBasicMaterial());
    floor.position.y = -.1;
    const scene = new Scene(), camera = new PerspectiveCamera();
    camera.position.set(0,1.62,0);
    scene.add(floor);
    scene.updateMatrixWorld(true);
    const heard = [];
    let frame = 0, wallDelay = 0;
    const clock = () => frame * 1000 / 60 + wallDelay;
    const sandbox = createSchoolPhysics({
      scene, meshes:[floor], doors:new Map(), camera, hit:() => null, activities:false, clock,
      onRagdollContact:strength => heard.push({frame,strength}),
    });
    const update = n => {for (let i=0;i<n;i++) {frame++; sandbox.update(1/60,1.62);}};
    try {
      // Allow the exact streamed trimesh colliders to arrive before the fall.
      update(25);
      const startedAt = frame;
      // Pin only the existing randomized initial joint rotation. This seed
      // makes a confirmed torso/pelvis contact with the ordinary X-key impulse.
      let seed = 18;
      const random = Math.random;
      try {
        Math.random = () => ((seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 2**32);
        sandbox.startRagdoll({feet:new Vector3(),impulse:new Vector3(0,.84,1.82),quiet:mode==='restore'});
      } finally { Math.random = random; }
      update(4);
      assert.deepEqual(heard,[],'no fall-start sound');
      if (mode === 'carry') {
        sandbox.moveRagdollAnchor([.8,.35,.1],true);
        update(8);
        sandbox.moveRagdollAnchor([.8,.85,.1],false);
      } else if (mode === 'early-stand') sandbox.endRagdoll();
      else if (mode === 'slow-render') {
        // Observe the existing UI watchdog after .13s of physics, before the
        // body has physically hit the floor. No velocity, positions or contact
        // data is injected into the solver.
        wallDelay = 5100;
        update(4);
        assert.equal(sandbox.ragdollReady(), true, 'wall-time stand option was made available');
        assert.deepEqual(heard, [], 'readiness itself is not a physical contact');
      }
      update(180);
      const shouldHear = mode === 'fresh' || mode === 'slow-render';
      assert.equal(heard.length, Number(shouldHear), mode);
      if (shouldHear) assert.ok(heard[0].frame > startedAt + 8 && heard[0].frame < startedAt + 120);
    } finally {
      sandbox.dispose();
      floor.geometry.dispose();
      floor.material.dispose();
    }
  }
});
