# Godot parity candidate

This branch starts from the source that produced Godot R5 (`d516ec6`).
The public baseline is `97c39510`. This is a **source/integration candidate**,
not a deployment of a new client, a server release, or a claim of full parity.

## Contracts

- Keep the canonical GitHub school GLB and Room 305 markers. Rebuild Godot's
  derived map packs together with the menu descriptor when world generation
  changes. Old packages remain mounts for previous exports.
- Never redirect classic `?room=` links into Godot. Do not publish either
  Worker from this branch. Read [the separate rooms rollout](GODOT_ROOMS_ROLLOUT.md).
- Do not reduce texture resolution, force VHS, or treat different render scales
  as a performance win. Compare the same camera and actual render scale.
- Scores and physical state in online modes remain authoritative. Local drills
  and records are on the device and are not a public rating or player profile.
- A room card, a headless test, or a successful health response is not proof of
  a public match. A compiled Web PCK is not proof that Vercel serves it.

## Release gates

1. Build and verify all imported assets, both map role packages and their
   SHA-256 pins. Run native gameplay/pack tests with the pinned 4.8 editor.
2. In Chromium, start normal Free, move, pause, resume and reopen. Verify mode
   labels, reads under a controlled network and useful failure/retry behavior.
   Verify touch wheel, independent look/movement, and controls at small landscape
   dimensions. List separately any emulated, physical, Safari, or audio gaps.
3. Compare material/lighting in like-for-like rooms, including 305 switches,
   and verify that optional cosmetic changes do not drop collisions or Hz.
4. Before public Godot room activation, verify two separate Worker namespaces,
   correct map pin and CORS, one **real browser** match on each supported path,
   and fallback/rollback for classic invites. For Operators, explicitly test
   phone transfer, clip manifest retrieval and shared playback.
5. Publish no package while any new blocker is unresolved or its scope is unclear.

## Not part of current acceptance

Full-school lighting matching or the entire sports/art catalogue is
not implied by one tested material and two ball activities. General
furniture sandbox, co-op ownership, shove/ragdoll/carry, equivalent public
Operators playback, permanent profiles and a complete physical-device matrix
need their own implementation and acceptance. Do not restore removed game modes.

### Walking camera comfort

Like Three.js, Godot exposes a separate walking-camera-bob switch (enabled by
default, including for older profiles). Disabling it only removes the stride
offset from the camera. It does not change input, crouching, step-up smoothing,
footsteps or animation. Reduced motion still overrides the switch.

### Horizontal movement in Solo Free

Measured in the pinned Godot scene: walk 2.4 m/s (including diagonals), sprint
4.3 m/s (including strafe), crouch 1.35 m/s, matching the Three.js normal
horizontal pace. Acceleration/braking follow the same horizontal constants.
This is scoped to Solo Free; Hunt and online retain their existing pace. It does
not claim jump, stamina, collision tolerances or animated gait are identical.

See [the acceptance matrix](GODOT_PARITY_ACCEPTANCE.md) for the full comparison.
