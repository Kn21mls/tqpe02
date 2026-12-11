# Wave 7 physics · O2-21

Base: Wave 6 playtest `370c88bb69b71084faf7589eb7eccd124e633fa4`. This is not a production release.

## Measured bracing wrist

The lead contact stays exactly where the grip ray hit. At grab time, the other wrist looks for a nearby facing surface on that **same** moving prop. The positions are remembered in prop-local coordinates, so the hand follows furniture rotation and translation. If the edge or a protruding part leaves no valid contact, the offhand retains its authored pose instead of reaching past the edge. Limb length, first-person head masking and original light-item interactions are unchanged. The new precise brace is local; remote avatars still use the accepted contact and existing secondary-arm approximation.

- `node --test test/grip-surface.test.js test/grip-arm-ik.test.js test/school-physics.test.js`: same-prop surface, unsupported edge, first-hit obstruction, shipped rigs, local furniture and light-item behavior.
- `node tools/check-pushpull-glb.mjs`: unchanged school and actual furniture movement. Local browser tests separately exercise normal mouse and touch; emulation does not certify a physical phone.

## Exact grip reaches the selected furniture

A normal touch on the rendered 40 kg sofa was refused: its first ray
from the player was unobstructed, but the independent authority ray
starting at the contact hit the sofa's own baked face at distance 0.
The authority now skips only triangles proven to belong to this exact
piece on grip/keep checks (including prospective driver holds); it
still rejects occlusion by other furniture, walls and live doors.

Use `node tools/check-grip-authority.mjs ws://127.0.0.1:4691/api/lan/socket --visual-contact --cardinal --coast`
with the local LAN server on 4691 to replay the captured contact.
This protocol probe alone does not count as rendered multiplayer.
