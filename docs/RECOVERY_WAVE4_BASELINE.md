# Wave 4: baseline and evidence

Baseline `9eed7947300b06a1a3b86c0b6bd365cac60286f4` on main; #204,
#205, #206 are unmerged drafts; the Wave 2 assets are private. Rules here
need no code or asset from those waves.

| G / O2 | Actually wired on main | Baseline evidence and gaps |
|---|---|---|
| G14 / O2-15 | `room-arena.js`, `chaos-delivery.js`: two teams, 3 s prep + 60 s; classic/relay are panel challenges; delivery depends on map and compatible peers. | LAN tests cover delivery, scoring, reset and old peers. No independent sport, interception or construction discipline. |
| G15 / O2-06,16,27 | Human seeker, 15 s prep + 90 s search, rotation, cover occupation/inspection, positional audio, personalized snapshots, and delayed decoys for matching clients. | Node tests cover rotation, room reconnect, visible events and through-wall checks. World and spectator paths still require real gameplay verification. |
| G16 / O2-17,43 | `room-operators-school.js`, `room-operators.js`, `operators-round.js`; 2–4 players, 180 s, sample cap 8 Hz, up to six 24 s clips. Real phone capture, camera handoff and event replay. | Node/socket tests cover normal mode start, camera control, replay visibility and restoration. These do not prove interesting goals or replay in 305. |
| G17 / O2-18,36 | RC07 has review anchors; Legacy doesn't. On main `school-review.js` validates metadata and `tour.js` renders replay from the recorded lens as a full view. | A shared recorded timeline is not the same as watching at the classroom screen. Need assigned seats, usable scene/presentation and two viewers for G17. |
| G10 / O2-01,01b,02,21,22,25,28,32,38 | Normal school physics, grab/throw/grip, barricades, ownership and ballistic checks. | Server tests for barrage/ownership cleanup and delivery. Solo basket/tennis/flips do not establish network sport. |
| G11 / O2-05,06,21,23,33,34,36 | Lockers and table covers, Ragdoll/shove, carry consent and restricted placement. | Focused LAN tests cover entry, exit and ownership. #205 timing fix is not part of this branch. |
| G02/G18 / O2-21,24 | Protocol 1; common hub/socket and mode rules; map pins, snapshot audiences, round sequence, reconnect and host transfer. Free is Solo. | Baseline tests cover old commands, owner migration and incompatible maps. Read-only public capability response `{"operators":1}` does not advertise RC07 or Wave 4 and does not establish an exact Worker revision. |
| G19 / O2-24,26 | Legacy and RC07 have separate pins; existing Potato/Medium presets. | Need matched rendered routes, p95/p99, memory, traffic and actual low-end devices; emulator is not hardware. |
| G20 | Existing build/map checks and rollback instructions; see `QA.md`, `RC07_NETWORK_ROLLOUT.md`, `WORKER_RELEASE_RUNBOOK.md`. | 73/73 focused Node tests on baseline. See separate QA for browser paths. No production room was created. |

Map pins: Legacy `6dc2485afc94…` / GLB `d61c2ff1…`, 16,256,464 B.
RC07 `93dc77f6a176…` / GLB `dd9b24c8…`, 18,557,200 B; the map
is rebuilt from the two unchanged game-asset parts. Metadata only here;
no new export, private photo, floor plan or source scan.

The plan's older status entries are useful leads, not a statement that
an old issue is resolved or that the public site serves draft changes.
