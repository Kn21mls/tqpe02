// Hall Monitor Hunt rules shared by the solo round (hunt.js) and the room authority (room-arena.js).
// Numbers follow the team design doc «Режим — Охота Дежурного» (vault 08 Игра).
export const huntRules = Object.freeze({
  prepSeconds: 10,
  roundSeconds: 180,
  firstRoundBonus: 3,      // extra head start in a player's first solo round
  reach: 1.9,              // metres from the panel to open it
  catchDistance: 1.07,
  lidSeconds: 2,           // hold E to open a panel lid
  lidTogetherSeconds: 1,   // with another student at the same panel
  lidNoise: 8,             // metres the open lid is heard
  sparkNoise: 20,          // metres a wrong switch is heard
  sparkMark: 2,            // seconds the hunter sees the sparking panel
  runNoise: 12,
  doorNoise: 10,
  hunterSpeed: 3.6,
  rushSpeed: 6,
  rushSeconds: 2,
  rushCooldown: 12,
  listenHold: 1,
  listenReveal: 3,
  listenRadius: 15,
  listenLookback: 5,
  listenCooldown: 20,
  markSeconds: 2,          // caught students light up the hunter for the living
  markCooldown: 20,
  maxPanels: 8,
});

// Use the accepted point of the sound, never the actor's later position.
// The caller supplies a sight ray so a closed door or a slab attenuates it.
export function huntSoundAudible(listener, source, radius, clear) {
  const range = clear ? radius : radius * (Math.abs(listener.y - source.y) > 2.4 ? .24 : .65);
  return listener.distanceToSquared(source) <= range * range;
}

// 3 panels for one student, one more for every two extra students, at most 8 (and no more than the map offers).
export function panelCount(students, available = Infinity) {
  const wanted = 3 + Math.ceil(Math.max(0, students - 1) / 2);
  return Math.max(0, Math.min(available, huntRules.maxPanels, wanted));
}

// Four or more students may skip one panel, which gives them a choice of route.
export function panelQuota(panels, students) {
  return Math.max(Math.min(panels, 1), students >= 4 ? panels - 1 : panels);
}

// The quota is fixed at the start; when fewer than four students remain it drops by one, never below three.
export function quotaFor(startQuota, startStudents, students, panels) {
  if (startStudents >= 4 && students < 4) return Math.max(Math.min(3, panels), startQuota - 1);
  return startQuota;
}

export function lidSecondsFor(togetherAtPanel) {
  return togetherAtPanel ? huntRules.lidTogetherSeconds : huntRules.lidSeconds;
}
