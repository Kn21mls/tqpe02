# Wave 7 physics · O2-21

Base: Wave 6 playtest `370c88bb69b71084faf7589eb7eccd124e633fa4`. This is not a production release.

## Measured bracing wrist

The lead contact stays exactly where the grip ray hit. At grab time, the other wrist looks for a nearby facing surface on that **same** moving prop. The positions are remembered in prop-local coordinates, so the hand follows furniture rotation and translation. If the edge or a protruding part leaves no valid contact, the offhand retains its authored pose instead of reaching past the edge. Limb length, first-person head masking and original light-item interactions are unchanged. The new precise brace is local; remote avatars still use the accepted contact and existing secondary-arm approximation.

- `node --test test/grip-surface.test.js test/grip-arm-ik.test.js test/school-physics.test.js`: same-prop surface, unsupported edge, first-hit obstruction, shipped rigs, local furniture and light-item behavior.
- `node tools/check-pushpull-glb.mjs`: unchanged school and actual furniture movement. Local browser tests separately exercise normal mouse and touch; emulation does not certify a physical phone.
