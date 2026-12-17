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
4. Before activating the existing Worker, verify the current rollback
   checkpoint, correct map pin and CORS, and a **real two-browser** match on
   each supported public mode. An old room need not remain playable on the
   Godot-only profile, but its code must fail clearly, and the prior deployment
   must stay recoverable. For Operators, test phone transfer, clip retrieval
   and shared playback.
5. Publish no package while any new blocker is unresolved or its scope is unclear.

## Not part of current acceptance

One material correction is not full-school lighting matching. Local sports
and furniture are not proof of the full school catalogue or network physics.
Public Operators playback and the physical-device matrix need their own
acceptance. Permanent server profiles and removed modes are not requirements.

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
not claim jump, collision tolerances or animated gait are identical. Solo
Free stamina now follows the same six-second sprint, one-second recovery
delay and 27% restart threshold; running against a wall does not spend it.

See [the acceptance matrix](GODOT_PARITY_ACCEPTANCE.md) for the full comparison.


### Measured visual and interaction slices

- Upper transom only: fixed-frame Chromium 143 at 640×360, FOV 72°, Medium,
  no VHS. Mean RGB error against the Three.js crop dropped 57.10 → 25.85
  (54.7%); luma 114.85 → 83.92, Three.js 58.34. Blinds, nearby ceiling and
  corridor floor control crops did not change in this transom-only slice;
  globally matched light and visual class 305 verification remain open. Canonical map and role packs
  were byte-identical. Graphics shown are gameplay renderings at fixed QA
  camera poses, not a real-hardware performance comparison.
- Next isolated floor fix: the baked Floor 2 role only. RGB error versus
  Three.js dropped 61.3% in the atrium crop and 65.1% from a second
  floor-facing view. Transom, blinds and atrium-ceiling control crops stayed
  byte-identical. Three.js captured the comparison frames before a remote
  font fetch failed; both Godot runs had no JS/HTTP faults. This does not
  confirm lighting parity in 305, changes to pendants, or a GPU speed-up.
- Free inventory shows actual held item geometry in the existing camera and
  scene. Native integration checks cover occlusion gates and real throws;
  keyboard/touch checks exercise the same inventory controls. No extra camera
  or hitboxes; this is not full first-person hand IK.
- A physical wastebasket now accepts a real thrown item in Solo Free. The
  placed fixture is on the current school's collision floor and has a bounded
  opening; dropping an item and a repeated bounce do not score. A native
  test confirmed ordinary paper throw and local record persistence. This
  does not implement the separately opt-in distance/medal task.

### Network and boot checks

- The exact prior draft `d56f2ec` ran two rendered Chromium clients in one
  isolated Godot-only Worker Seek room. Both reached the school and the guest
  recovered the same session identity after its real socket closed. The
  seeker correctly had no hider coordinate; the browser test did not assert
  movement. A separate native pair verified anonymous listen, decoy, natural
  timeout and role swap. This is not a public Worker release.
- Chaos shove uses the existing server target list and acknowledgments.
  Two independent native clients exercised a real shove, frozen fallen state,
  and acknowledged recovery via the contextual touch action. The fall uses
  the authored poses, not a jointed ragdoll. The local Worker build, route
  and map were unchanged. The carry slice uses the existing authority and
  binds the choice to the displayed offer. Three native clients verified
  enemy shove, private decline, new touch consent, carrier/passenger motion,
  blocked get-up while held, drop/recovery and cleanup. No real-browser,
  physical-mobile, jointed-ragdoll, or wall-navigation acceptance claimed.
- Exact staged Web boot test corrupts WASM while valid menu pack bytes
  continue. Retry remains available in both languages and clicking it
  recovers the real game menu. See [the foyer receipt](GODOT_FOYER_RETRY.md).

### Next release blockers

1. On look-dev: still compare blinds, other floors, pendants and 305 with the
   identical current map, light switches, clean view and output size.
2. On network physics: use the same server-confirmed geometry at the moved
   pose for player/prop/door sweeps before enabling shared furniture. Default
   static collision at the former sofa position is a known blocker. Test real
   two-person ownership, transfer, obstruction, release and reset. Full
   jointed ragdoll and browser/obstruction acceptance for carry remain open.
3. Repeat Web modes on the combined export, then public-room smoke and
   rollback only with a verified release and active Worker version. Safari
   and physical phones still need separate confirmation.
