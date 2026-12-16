# Godot migration checkpoint

This is a development branch, **not a release candidate**. Legacy production is unchanged. The original 105 criteria and their prior results remain in [the acceptance matrix](../docs/recovery/ACCEPTANCE_MATRIX.md); they are not reclassified by a successful Godot test.

| Scope | This checkpoint | What evidence does not yet establish |
| --- | --- | --- |
| Startup and menu | Verified with automated input on a desktop runtime and a headless engine: Living School, five mode choices, Free, Hunt, movement, pause, resume, return, room forms. | Mobile hardware, Safari, Windows/macOS runtime, complete settings and accessibility parity. |
| Assets and controls | RC07 level, imported menu sets, player rig and first-person controller. Solo applies a separate architecture overlay; room pin stays unchanged. | Matched coverage of every room, interaction, performance or lighting setup. |
| Free | Partial: local exploration, doors, paper-plane flight, cover entry/exit, optional ambient presence. | Original sports, full sandbox, verified sightings, sound/art acceptance; separate virtual tests do not certify classroom traversal. |
| Hunt | Partial: local game and station rules; authority integration. | End-to-end playthrough on every route and role, timings and independent difficulty review. |
| Chaos, Seek, Operators | Partial: existing local authority adapter and mode-specific flows; see QA handoff for exact runs. | Complete rounds through each real client, all feature-parity items, full replay and visual acceptance. |
| Distribution | Linux/Windows/macOS/Web package commands use pinned templates. | Native Windows/macOS launches, low-end physical devices, browser coverage, release performance. |
| Public release | **NO-GO**. | Human playtest, equivalent legacy comparison, private preview acceptance, release and rollback authorization. |

Run the pinned build/test commands in [ENGINE.md](ENGINE.md). Verify play through Boot, not by counting imported assets or completions in mock-only fixtures.

## Recorded local gates

- World check: 318 assertions against both packed profiles, spawn/floor support after eviction and reload, streamed geometry/parity IDs, independent Solo doors. Solo: 91 hinges and 371 covers; local room profile: 89 hinges and 383 covers. Reviewed grey locker fronts include 322 individually validated perforated leaves. No new real-world plan inputs.
- Hunt: 170 rules vectors, fixture completion and real-map AI route reaching its targeted panel after both stair flights and independent doors. This does not certify all routes or a natural winning round.
- Chromium export checkpoint: real canvas click, Free loaded, W/D render difference, Esc, resume/reacquire, and return to menu worked in software WebGL2. Earlier full Web checkpoint took 5.2 s to menu and 20.1 s from Play to ready; it was slow under SwiftShader. These numbers are **not** hardware performance measurements. One PCK still contains the map: residency/eviction is dynamic, but bandwidth streaming of separate on-demand map packages is not delivered here.
- Local room tests use the checked-in RC07 LAN authority, not production. Host and guest are separate headless clients using the real boot UI. This doesn't prove public-room compatibility, natural score outcomes, cross-platform replay, or low-end performance.
- Local two-client Boot runs: Hunt, Seek, Chaos and Operators passed lobby, room entry, reconnect, result/rematch and teardown scenarios. Operators recorded an in-game action, returned a validated 11-frame v1 replay to both clients and activated the 305 replay camera. This is actual scene/network state from the Godot clients, not recorded live video or a graphical replay test. Enable `NIS_PLAYTEST_RECOVERY_W4=1` for the tested LAN profile; the bare server omits wave capabilities. Full scores/wins and all optional mechanics remain unverified.

## Optimization follow-up

- The standard Web build loads a small first PCK and fetches content-addressed world PCKs only on Play. Shared world data serve both room and Solo sessions; the Solo pack adds only the separately maintained profile data. Pack length and SHA-256 are validated before mounting, packs remain resident for same-tab reuse, and the legacy site/server are unchanged. This is **deferred network loading**, not per-zone network delivery. Runtime terrain/geometry residency and eviction remain separate.
- Web defaults to optional adaptive 3D resolution; the 2D UI and fixed-rate physics are not resized. Manual quality is still available, FPS can show actual current 3D scale, and setting/reduced-motion behavior remains reversible. Fast flick input is conserved. The touch fixture checks separate move/look fingers, crouch, and actual mode HUD actions without simulated mouse duplicating them.
- The room client now waits for the actual assigned spawn ring rather than a previously warmed spawn before acknowledging ready. This gate is latched per authoritative placement, so walking well beyond that initial ring doesn't freeze input. Operators playback can request the camera's own resident scenery.
- The local Chaos objective test completes both timed legs without player abandonment, with real button/key input and server scoring. Do not promote this to verification of every mode, rendering platform, world route or acceptance criterion.
- Two independent local Boot clients also completed an Operators assignment with a scored wave, consensual handset transfer, reverse-shot landing, and two validated takes (17 and 18 frames), then a 305 Duet replay and rematch. The 600 views are in-game scoring, not public video traffic. This is headless end-to-end gameplay, not graphical replay acceptance. Run `node godot/tests/room_boot_pair.mjs {chaos,operators} --objective` one mode at a time against the loopback W4 service.
- Decorative-only distant index LODs preserve near meshes and existing collision/navigation/doors; world and pack tests cover both profiles. A fixed 640×360 local llvmpipe atrium comparison measured 932,057→720,129 drawn primitives and 259.7→227.6 ms/render (6 samples per run); draw calls rose 320→377 due to finer grouping. This is not an FPS claim for a physical GPU or an A/B with the legacy renderer.
