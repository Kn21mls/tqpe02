// The player follows the furniture on foot. Heavier pieces allow less
// movement; the Rapier motor independently applies physical mass/friction.
export function furnitureGripWalkSpeed(mass, contact = null) {
  const kilograms = Number.isFinite(mass) ? Math.max(20, mass) : 40;
  const free = Math.max(.72, Math.min(1.20, 1.20 - (kilograms - 20) * .0075));
  const unit = value => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  // Effort models running into static friction or a heavy moving object;
  // extension models a desk that cannot follow us. Ease in and leave a
  // small range to correct direction or intentionally break the grip.
  const effort = unit(contact?.effort);
  const stretch = unit(contact?.stretch);
  return free * (1 - .30 * effort ** 2 - .54 * stretch ** 2);
}
