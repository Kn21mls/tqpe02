// Predict only the locally accepted carrier. The passenger's fall/recovery and
// ordinary walking remain independent of this movement policy.
const carryWalkSpeed = 2.25;

export function carryLocomotion(game) {
  return game?.phase === 'round' && typeof game.carryPartner === 'string' && !game.carriedBy
    ? carryWalkSpeed : null;
}
