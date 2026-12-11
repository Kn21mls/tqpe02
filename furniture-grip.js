// The player follows the furniture on foot. Heavier pieces allow less
// movement; the Rapier motor independently applies physical mass/friction.
export function furnitureGripWalkSpeed(mass) {
  const kilograms = Number.isFinite(mass) ? Math.max(20, mass) : 40;
  return Math.max(.72, Math.min(1.20, 1.20 - (kilograms - 20) * .0075));
}
