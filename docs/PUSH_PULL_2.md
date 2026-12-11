# Push & Pull 2.0 (O2-21)

Preview candidate only. Checkpoint: `checkpoint/pre-push-pull-2-fd95512`.
Do not merge to production until a separate acceptance decision.

## One contract for the five slices

- The exact furniture surface contact comes from the existing map ray and is stored in object-local coordinates. Physics follows the capsule's **accepted world-space horizontal displacement**, not WASD or camera pitch. Force goes through Rapier, at a contact lever arm; resting input pulls nothing. Blocking and excessive separation stop or release the grip. The light-item path remains separate.
- The character uses current contact, effort and reach to pose the existing arms. Hands must not stretch and the first-person visibility mask remains unchanged.
- Online there is one Rapier driver per object, not one physics instance applying forces per participant. Join, contact, accepted displacement, release, authority handoff and visibility are server-governed. A server without the capability offers exclusive legacy ownership. A frontend preview cannot upgrade the public room Worker.
- Desktop: hold left mouse and use WASD; let go to release. Mobile: hold contextual action while using left stick to walk and right stick to look. Pitch does not lift heavy furniture. Scrape audio follows actual movement, not input.
- Real-floor and collision measurement is distinct from feel and visual acceptance. A stationary stuck piece is not fixed by disabling collision.

## Acceptance on the shipped school

1. Walk backwards with a sofa; reverse and move sideways without releasing. Grip a corner and turn it. Release and check coast; stand still and check no automatic pull.
2. Push against a wall, player and closed door. Traverse a sufficiently wide doorway; test a physically blocked door as a barricade, then remove the piece and reopen. Check camera and arms do not clip or stretch abnormally.
3. Two new clients grip different points on one prop, pull together and oppose. Release/disconnect the driver; the helper keeps the object. The watching client should see one prop and both arms.
4. After a fall, pause, losing pointer capture or a round change there is no stuck grip. Light items can still be picked up, rotated and thrown. Repeat on mobile; emulation is not a physical phone.
5. Distinguish protocol-only LAN/Worker results, fully rendered clients, and a human feel check; record failures rather than accepting a substitute.

## Preview limitations

- The hosted frontend preview is suitable for Free Play. Cooperative rooms require the **same** branch's LAN authority or a compatible Worker. The public Worker is not part of this preview release. An old authority negotiates no cooperative grips.
- Solo furniture keeps Rapier momentum after release. For cooperative rooms, the last driver can stream a short, collision-checked Rapier coast after orderly release (up to 500 ms and 24 cm of horizontal travel). The driver has no grip during this window. A fresh grab, interruption, invalid movement or timeout ends the coast. Handoff to a remaining grip keeps the validated pose and does not clear their contact.
- Before committing a cooperative driver update, the authority verifies the driver can still reach their fixed contact. A lost contact rejects the update and transfers the previous accepted pose to a still-reachable helper immediately; it does not leave the crew stuck or teleport the prop.
- Actual-map physical and socket checks do not replace two rendered players or a physical phone. The room authority checks ownership, bounded motion, reach and obstructions; full compound colliders stay in the one driver's Rapier simulation. Both LAN and packed Worker ignore only that exact prop's own authored faces on its motion sweep, never overlapping unknown faces, other furniture, or doors.

For the physical fixture: `node tools/check-pushpull-glb.mjs`. For the two-client protocol fixture, start LAN on port 4691 and run `node tools/check-grip-authority.mjs ws://127.0.0.1:4691/api/lan/socket --cardinal --coast`. It can also be pointed to a local workerd on loopback; `node tools/check-grip-self-collision.mjs` checks actual source geometry without networking. See [the combined playtest route](PLAYTEST_PUSH_PULL_2.md).
