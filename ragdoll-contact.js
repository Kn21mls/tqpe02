import {Quaternion, Vector3} from 'three';

// Only an early, substantive contact with support can sound. The clock
// retires the probe; it never determines when a thump plays.
export function createRagdollContact(world, segments, onContact) {
  const candidates = ['pelvis', 'torso'].map(name => {
    const {body, collider} = segments.get(name);
    return {body, collider, linear: new Vector3(), angular: new Vector3(), rotation: new Quaternion()};
  });
  const normal = new Vector3(), local = new Vector3(), offset = new Vector3(),
    speed = new Vector3(), postLinear = new Vector3(), postAngular = new Vector3(),
    rotation = new Quaternion();
  let elapsed = 0, listening = true;

  return {
    cancel() { listening = false; },
    beforeStep(dt) {
      if (!listening) return;
      if ((elapsed += dt) > 2) { listening = false; return; }
      for (const probe of candidates) {
        const {body, linear, angular, rotation} = probe;
        body.linvel(linear);
        body.angvel(angular);
        body.rotation(rotation);
      }
    },
    afterStep() {
      if (!listening) return;
      let strongest = 0;
      for (const {body, collider, linear, angular, rotation: beforeRotation} of candidates) {
        // A stationary torso and its swivelling clothing make no heavy hit.
        if (linear.y > -.5) continue;
        body.rotation(rotation);
        body.angvel(postAngular);
        body.linvel(postLinear);
        world.contactPairsWith(collider, other => {
          // No triggers, joint impulses, remote proxies, or moving props.
          const support = other.parent();
          if (other.isSensor() || (support && !support.isFixed())) return;
          world.contactPair(collider, other, (manifold, flipped) => {
            manifold.normal(normal).multiplyScalar(flipped ? 1 : -1);
            if (normal.y < .55) return;
            const geometryOnly = manifold.numSolverContacts() === 0;
            let impulse = 0, approach = 0, ccdApproach = 0;
            for (let i = 0; i < manifold.numContacts(); i++) {
              const distance = manifold.contactDist(i);
              if (distance > .012) continue;
              const point = flipped ? manifold.localContactPoint2(i, local) : manifold.localContactPoint1(i, local);
              if (!point) continue;
              offset.copy(point).applyQuaternion(beforeRotation);
              const before = speed.crossVectors(angular, offset).add(linear).dot(normal);
              if (before > -1.08) continue;
              offset.copy(point).applyQuaternion(rotation);
              const after = speed.crossVectors(postAngular, offset).add(postLinear).dot(normal);
              if (after - before < .36) continue;
              const solved = manifold.contactImpulse(i);
              impulse += solved;
              if (solved > 0) approach = Math.max(approach, -before);
              // This Rapier build can expose only geometric contact after
              // CCD hits a mesh. Require near touch and a stronger measured
              // slowdown at both the contact point and the segment centre.
              if (geometryOnly && !solved && distance <= .008 &&
                  before < -1.45 && after - before > .85 &&
                  postLinear.dot(normal) - linear.dot(normal) > .40) {
                ccdApproach = Math.max(ccdApproach, -before);
              }
            }
            // Discard standing or resting contact pressure, even if there was
            // motion from a joint elsewhere in the rig.
            const verified = impulse / body.mass() >= .20 ? approach : ccdApproach;
            strongest = Math.max(strongest, Math.min(1, verified / 4));
          });
        });
      }
      if (strongest > 0) {
        listening = false;
        onContact(strongest);
      }
    },
  };
}
