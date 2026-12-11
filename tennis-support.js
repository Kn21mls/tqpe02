import {QueryFilterFlags, Ray} from '@dimforge/rapier3d-compat';

// Clean-catch practice uses its own support check: school statics are not the
// only surfaces a ball can land on. Keep ordinary wall reflections unchanged.
export function tennisHasSupport(world, ball, collider, player, radius) {
  const centre = ball.translation();
  let lowerContact = false;
  world.contactPairsWith(collider, other => {
    if (lowerContact || other.isSensor() || (player && other.parent()?.handle === player.handle)) return;
    world.contactPair(collider, other, manifold => {
      if (Math.abs(manifold.normal().y) < .72) return;
      for (let i = 0; i < manifold.numSolverContacts(); i++) {
        if (manifold.solverContactDist(i) <= .001 &&
            manifold.solverContactPoint(i)?.y < centre.y - radius * .35) {
          lowerContact = true;
          break;
        }
      }
    });
  });
  if (lowerContact) return true;
  // A settling soft contact is not always represented by a solver point.
  // Exclude the ball, player and sensors; allow only a nearly touching surface.
  const support = world.castRayAndGetNormal(new Ray(centre, {x:0,y:-1,z:0}), radius + .001, false,
    QueryFilterFlags.EXCLUDE_SENSORS, undefined, collider, player);
  return Boolean(support && support.timeOfImpact > 0 && support.normal.y >= .72);
}
