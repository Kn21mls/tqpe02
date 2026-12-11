# O2-17 / O2-43: Operators VHS contract, v1

Tracks [#29](https://github.com/Kn21mls/tqpe02/issues/29) and [#54](https://github.com/Kn21mls/tqpe02/issues/54). O2-18 and room 305 are separate; this implementation has no hardcoded map coordinates.

- Authority owns `createOperatorsRound(teamIds, monotonicNow, {visible})`; use the room's **accepted camera poses** only. The pose includes world-space lens XYZ, Three.js yaw and pitch in radians. Visibility must include walls/doors; default is deny. Remote actor XYZ is also supplied at lens/eye level. Recording is game-state only.
- Member actions: `record`, `stop`, `offer(targetId)`, `accept`, `claim`, `play(clipId)`. Camera handoff is consensual, range-limited, and rechecks visibility at acceptance. Dropping the holder safely stops their clip, preserving it if long enough.
- Only trusted gameplay systems call `signal(kind, [x,y,z], time)`. Supported signals: anomaly, creature, stunt, comedy. Visibility, distance, viewing direction, and a cooldown decide whether a signal scores. No socket event may invoke `signal` directly.
- Per-member `snapshot(id)` is a UI-agnostic state contract. Review summaries expose score and simulated views. A shared playback anchor `view.at` uses the same relative clock as `now`; renderers sample `sampleOperatorsClip(clip, roomNow - view.at)`. Clip data is only for round members in review; no early clip/actor dump. Future transport should fetch individually and avoid placing frames in recurring snapshots.
- Budgets: 2–4 players, 3 minutes per round, 6 clips, 24 seconds per clip, up to 8 samples/sec, 16 noteworthy events per clip. No free-form event payloads, raw media, or persistent storage. NIS Tube can use the summary/clip API without running scoring in the UI.

The engine and automated simulation tests are implemented. Operators is **not advertised in the lobby** at this milestone: LAN/Worker glue, trustworthy live lens poses and signals, playback renderer, and NIS Tube markup remain to be integrated. No camera/screen/microphone permission is used. Design, live menu and map assets are unchanged.

Tests: `node --test test/operators-round.test.js`.

## Opt-in room transport
`createOperatorsRoomRules({visible, cameraPose})` in `room-operators.js` plugs into `createRoomHub`. It does not register the mode by itself. The authoritative camera adapter receives accepted body pose, body flags and member ID, and must return the lens pose (or null). The current generic four-value pose does not carry camera pitch; the test adapter uses a level lens, not a production pitch solution.

- Commands: `operators-record`, `operators-stop`, `operators-offer` (`target`), `operators-accept`, `operators-claim`, `operators-play` (`clip`), `operators-clip` (`clip`). Start is owner-only with 2–4 already-connected players. No late guest joins while filming/reviewing.
- Per-member room snapshots mount state at `game.operators`. Playback uses a team-clock anchor updated in the final snapshots; final snapshots omit live poses. Pull an individual clip via `operators-clip`; the response is a requester-only `event`, rate-limited to one a second. Other players do not receive clip payloads. Do not subscribe every peer to clip data every tick.
- Current round storage is in-memory. Durable/Worker restore is not implemented, so do not register this experimental adapter on the public Worker. Map-aware collision and full camera pose ingestion are still needed for the real school.

`node --test test/operators-room.test.js` uses two independent local WebSocket clients plus a denied late join. It checks team membership, camera transfer, shared review anchor, and requester-only clip fetch using the real room protocol; it is not a school-rendering or browser test.

## Browser playtest (loopback only)
1. From the repo root, run `node tools/operators-lab.mjs`, then open http://127.0.0.1:4689 in two independent tabs. The lab is not served by Vercel/the normal school lobby.
2. Create/join with the displayed room code. Start as host. Move with arrow keys or the buttons; the amber laboratory marker is an authoritative in-frame anomaly.
3. Record for a second, offer the camera to the other player, and accept on that player's tab. Record a second clip and stop it.
4. Choose Review as room host then choose a scored NIS Tube clip. Both tabs display the same clip and world-event timeline, replayed from the recorded pose data.
5. Automated version: `node tools/check-operators-lab.mjs` (Playwright Chromium must be installed; `CHROMIUM_EXECUTABLE_PATH` may point to an available compatible browser).

This validates the live browser room and replay loop with two isolated Chromium contexts (one with mobile viewport and touch emulation). The lab uses neutral top-down geometry, not a new design for the game. It does not demonstrate the real school in first person, a physical mobile, Worker durability, or the cabinet 305 finale.

## Private real-school LAN preview (Wave 7)

Start the ordinary school LAN server with `NIS_PLAYTEST_OPERATORS=1 npm run lan`. Open its LAN URL with **`?operators=1`**; create a room, then share its generated invite (the opt-in is carried into the invite). Wait for both browser clients to enter and start a round as host. Use normal movement and jump. The camera holder can record/stop with V or the in-match control, offer it to a nearby visible player, and that player accepts with J or tap. A jump only scores if an accepted supported-to-air-to-supported teammate trajectory happened within the recording lens, is in range, and is visible through the real school and current door state. Host can open Review. Each team member sees the same clip selection and time; see first-person replay below.

The capability is explicit LAN opt-in, never in public discovery, 4-player maximum even if capacity is requested larger, no Internet Worker registration, no room 305 dependency. Feet, permitted step length/support, geometry, and bounded yaw/pitch are validated for the LAN mode; recreating the lens is approximate during crouch transitions. No real media, camera or microphone permissions. Creature, anomaly and comedy sources, historical scene reconstruction, durable/public authority and real device remain separate milestones.

Validate once the opt-in LAN server is running on loopback with `node tools/check-school-operators.mjs http://127.0.0.1:4682`. Two independent WebSocket clients exercise authored spawns, privacy, invalid positions and pitch, supported in-frame jump, camera handoff, round review and clip isolation.

### First-person school playback (Wave 7, second slice)
During Review, selecting a clip renders the existing school through a separate camera following the clip's sampled lens. A muted marker tracks teammates captured in frame, and a brief amber marker indicates a gameplay event. The live avatar pose and collisions are not changed. The clip currently renders the preserved end-of-round school state; it does not reconstruct past door orientations, furniture motions or humanoid animation. Clip data still never contains screen video, real audio or non-team snapshots.

Reproduce the ordinary Chromium UI smoke (one rendered school client and one independent WebSocket guest) with `node tools/check-school-operators-browser.mjs http://127.0.0.1:4682` against the opted-in server. It verifies actual rendered frames through the detached playback camera, not only a review label.

### Historical doors (Wave 8)
A clip stores a door-open baseline and bounded authority deltas for accepted door commands. During playback, recorded doors are rendered at their closed or signed quarter-turn transform; the rendering override is restored immediately, even if rendering fails. This does not replay the swing animation. Clips made before this version (or an over-budget track) still replay with the current scene state. Furniture physics and exact humanoid skeletal tracks are not represented.

### Private local Workerd restart (Wave 8)
The separate local-only `internet/operators-local-qa.toml` test config hydrates an archive explicitly alongside the normal room checkpoint. The sealed clips, shared review anchor, player IDs and existing session tickets survive process replacement before reconnect grace expires. The room selects an owner again on reconnection, with advanced owner epoch. No pending handoff, half-recorded clip or stale camera pose is restored. The archive is bound to the map pin and version. A different map or incompatible archive fails closed.

Repro for developers: build/check the pinned arena pack, then use `wrangler dev --local --ip 127.0.0.1 --port 4704 --config internet/operators-local-qa.toml --persist-to <unique-local-path>`. Run `node tools/check-operators-worker-restore.mjs seed <temp-ticket-file>`, stop the local process, start a fresh process with the same storage path, then run `node tools/check-operators-worker-restore.mjs resume <temp-ticket-file>` within the reconnect grace window. Delete the disposable storage/ticket file afterwards; do not publish them. The public Worker remains unchanged and must not register this mode. This protocol check is not public Worker durability/load verification or a second rendered client.

Two-renderer repro: `node tools/check-operators-two-renderers.mjs http://127.0.0.1:4682`. Use hardware accelerated Chromium; optional `NIS_OPERATORS_SOFTWARE=1` makes software mode explicit. The script requires two independent actual school renderers, real jump input, accepted score 20, consent handoff and a shared clip anchor. In this cloud environment two attempts reached both world views but did not pass all criteria: one clip was unscored; another exposed greater-than-one-second pose gaps and handoff expiry. Do not translate the two-socket protocol result into a successful two-renderer acceptance.

### Recorded player poses and a second real event (Wave 8)
New school clips store the accepted world-space feet Y and coarse crouch/jump flags for teammates already visible to the lens. Review reuses the existing student rig and standard idle/walk/run/crouch/jump poses. It interpolates world position and facing and estimates planar speed; it is not a capture of exact skeletal motion, ragdoll, emotes, or continuous visibility. Older clips keep the position marker fallback. Avatar draw state stays separate from the live team.

A real accepted school door command can now also record a low-value (4-point) `door` event if the door center is within the lens cone and passes authoritative geometry visibility; it is not called an anomaly. Repeated commands within the ordinary per-kind scoring cooldown do not generate repeat views. Invalid keys never enter the clip. Furniture authority and physical furniture playback remain open.

### Film a grounded emote (Wave 9)
With two nearby Operators, one starts recording and the other uses the existing **B** action while on the floor. A real room-approved emote can record as 12-point comedy only if the actor and event are visible in the recorder's lens. No raw input stream is captured. Replay samples the appropriate existing student animation at the event-relative time; it does not store a skeleton track. The producer rejects fabricated scoring commands, unknown emotes, ungrounded actors, cooldown repeats and self-scoring. Doors and jumps remain independent scoring categories.

### Rendered and restart acceptance (Wave 9)
Run the real-school private LAN server, then run `NIS_OPERATORS_EVENT=emote node tools/check-operators-two-renderers.mjs http://127.0.0.1:4682`. Both Chromium contexts enter through the normal game lobby and render the actual authored school. The harness aims the recorder using the existing localhost-only diagnostic without sending commands or constructing snapshots; the actor uses genuine keyboard input. Both clients must show the same 12-point result, request the clip with its recorded actor event, draw the replay and share the same anchor. The guest's WebSocket is then interrupted: the regular application reconnect must return the original participant and playback selection. This passed in the cloud, even with optional `NIS_OPERATORS_SOFTWARE=1`. The separate two-renderer **jump** case and physical devices are not asserted by this successful emote route.

Set `NIS_OPERATORS_EVENT=emote` on **both** calls to the local Workerd seed/resume probe above to verify that the sealed clip also restores its animation metadata, not just the old timed stunt event. The browser reconnect test above stays on the same running LAN authority; do not confuse it with the fresh local Workerd process test.

### Review, rematch and originality (Wave 10)
Host can select **Rematch** after a completed review with at least two connected players. It starts a new filming epoch with fresh school starts, doors, clip list and camera. No review camera, old clip cache or in-flight command for the previous round may cross into the new round. The same clip number can be used again safely because requests, events and the HUD are bound to the round.

Labels keep **simulated views** separate from **team members who requested the selected clip**. Those requests count once per member and per clip (not as proof of watching), even if the player reconnects or the local worker restores. Repeating an approved event type at roughly the same world location in the same round retains the footage but cannot increase originality points or simulated views; different valid event types are independent. The signature is an approximate .75 m location cell and, for an animation, its accepted emote. No novel data is harvested from an untrusted client.

Add `NIS_OPERATORS_REMATCH=1` to the rendered emote route above to check both real browser clients leaving the first result, entering the next round and rendering a distinct clip despite reuse of clip ID 1. Furniture is intentionally not in this change: the current private Operators room emits approved poses, events and doors, but not an authored authority-backed furniture transform stream.

Wave 10 protocol acceptance on the authored map: set `NIS_OPERATORS_REMATCH=1` on the two-socket LAN probe and on the local Workerd seed/resume sequence. LAN verified owner-only rematch, rejected a stale clip request and played a distinct empty second-round clip under ID 1. The fresh local process recovered two unique clip requests and both ticketed players; the restored owner then moved both to round 2 without old replay data. These are real socket/authority results, not proof of the new Rematch control on two rendered clients.

### Review result and privacy contract (Wave 11)
The review-only `game.operators.result` is identical for every team member: clip count, team score, simulated views, original and repeated accepted event totals, distinct participating requesters across the team's clips, and the best clip number (stable clip order for a tie). It contains no player IDs, lens/feet data, clip trajectories or requester identities. Non-members do not receive it; filming does not expose a live score feed. The match-only result line reads this contract. It does not change the main menu, lobby or any artwork.

Furniture remains blocked on a shared authority stream that admits a stable authored prop ID at a known start pose and emits only server-accepted states. LAN/Worker item and grip rules are not duplicated in Operators. No predicted client transform is replayed; the doors and player recording rules still apply.

### Two rendered clients: focused Rematch acceptance (Wave 11)
Use `NIS_OPERATORS_REMATCH_ONLY=1 NIS_OPERATORS_EVENT=emote node tools/check-operators-two-renderers.mjs http://127.0.0.1:4682` for the new path only. This passed on two independent rendered Chromium contexts of the authored school with `NIS_OPERATORS_SOFTWARE=1`. Both displayed the same result with two real requester counts and actually rendered a pitched-camera clip. An ordinary host Rematch click put both into clean round 2; the result and playback reset; both then recorded/replayed clip number 1 again, but its lens was distinct (level camera from the new spawn), proving no stale playback cache. The initial camera alignment uses the existing loopback-only diagnostic; creation, record, stop, review, play and rematch are ordinary controls. This route intentionally does not repeat previously passed comedy scoring, transfer or reconnect gates, and does not certify physical mobile. A combined broad run first stopped at the old score assertion under software-render pose stalls; only the supplemental focused route is qualified here.

### Team view target (Wave 12)
Each private round always has a visible goal: 160 / 320 / 500 **simulated views** for a starting crew of 2 / 3 / 4. NIS Tube reads the static contract `game.operators.target = {kind:'simulatedViews', amount}`; no running progress or score is sent during filming. The sealed common review result exposes `targetReached`, calculated from the existing approved-original clip views, never from the number of actual team members who opened a clip. Disconnecting, reconnecting or recovering an archive cannot change a round's target. A new retry uses the fresh-round roster. Both success and miss use ordinary review; on a miss the owner sees Retry target. There are no XP, map or presentation dependencies.

Set `NIS_OPERATORS_TARGET=1` on `tools/check-school-operators.mjs` for the actual two-socket miss → owner retry → target hit flow. The rendered verification entry is `node tools/check-operators-target-browser.mjs http://127.0.0.1:4682` on an opted-in local server, with optional `NIS_OPERATORS_SOFTWARE=1`. Tool verification uses no physical camera, real screen recordings or microphone. Furniture history still requires the separately missing trustworthy authored prop-state stream.

### Authored grounded furniture (Wave 14, private opt-in)
Start private LAN with `NIS_PLAYTEST_OPERATORS=1 NIS_PLAYTEST_OPERATORS_FURNITURE=1`; use `?operators=1&grip2=1` on each gripping client. The feature is off by default. The map catalogue is built from the unchanged school GLB; only verified complete heavy sofas enter this initial slice (maximum two per room). The first accepted grab uses the immutable authored start transform, and movement is admitted only through the existing shared item/visibility authority, the driver's fresh school-accepted body step, bounded yaw/position, and real floor support. A stationary driver cannot accumulate tiny corrections. This first slice has one driver per sofa; no helpers or free throw, flying props, pitch/roll or impact reconstruction. The existing browser Rapier still solves live contacts.

The camera stores at most two visible accepted object poses per sample. An opted-in clip adds `objectIds` and optional `frames[].objects = [[id, worldXYZ, worldQuaternion]]`. Public preview mode lists and common review summaries do not expose those records. The renderer only borrows existing prepared visual meshes within its detached draw, restores them even if drawing fails, and does not update live colliders. For experimental prop-track clips, currently moved prepared sofas that have no captured transform in the frame are hidden only during the replay draw; the prior live image cannot leak into the historical frame. Do not read a hidden or unknown prop through this track. If a tracked visual is not prepared, the renderer cannot reconstruct it yet. The current round is required for item actions, and review releases the active owner immediately without moving the last accepted pose. Legacy non-negotiated viewers do not advertise gripping support. One contiguous visible accepted displacement of 0.18 m can contribute one 10-point `prop-motion` event per prop/clip, subject to existing originality/score policy. Client event labels cannot award it. Existing clips without a prop track still work. No capture of real camera, screen or audio.

`node tools/check-operators-furniture.mjs ws://127.0.0.1:4682/api/lan/socket` verifies the known authored sofa over two actual private school sockets. This is not mouse-level/playfeel acceptance, a complete rigid-body collision replay or evidence for furniture types other than this supported initial slice.

Final positive protocol route on the unchanged school: two actual LAN sockets observed the approved sofa from its catalogue home, tracked three grounded driver steps and a bounded yaw change, and agreed on the latest accepted transform. The active grip settled at normal review. A legacy-capability guest could request the same clip without being told it could grip. The sealed clip included distinct position/yaw samples and one accepted 10-point movement event. Exact mouse-level dual-renderer replay remains pending, in particular prepared geometry on a viewer who was never near the source sofa.

### Private local LAN restart checkpoint (Wave 15)

Optional QA host only: set `NIS_PLAYTEST_OPERATORS=1 NIS_PLAYTEST_OPERATORS_FURNITURE=1`
and `NIS_OPERATORS_LOCAL_CHECKPOINT=/absolute/private-dir/clips.bin`. Use a
fresh owner-only directory outside the checkout (`mktemp -d` on macOS/Linux).
The host binds only to `127.0.0.1`. The 0600 file contains private rejoin
tickets: do not commit, share, or copy it into static assets. Do not open the
same checkpoint from two hosts at once. Remove it when QA ends. It is not a
user export, a Worker migration, or long-term storage.

At most two non-lobby private Operators rooms and 2 MiB total; atomically
replaced at most once per second. A restart loads the same map version within
existing rejoin grace. Up to two live accepted sofa transforms are saved
separately from bounded sealed VHS clips; ownership, active grabs/coast and
unfinished shots do not survive. Restored sofas start idle at their last
saved grounded pose. The separate replay track is unchanged, and requesting
a clip neither applies its furniture pose to live authority nor sends footage
to the other peer. NIS Tube keeps the same aggregate and clip schema: no
real media, no new public fields, no scores from saves/restores. The file
format is for the same local build/Node and does not promise recovery after
a power failure. Shots after the last completed checkpoint can be lost.

Reproducible protocol acceptance on the pinned school, on a free local port:
`node tools/check-operators-furniture.mjs ws://127.0.0.1:4768/api/lan/socket --restart`.
It kills the first local process after a verified save, starts a fresh one,
rejoins the same two tickets, and compares the private clip and accepted live
pose. It is not a two-browser visual acceptance test.

### Editorial categories and combinations (Wave 16)

Default-off private school host flag: `NIS_PLAYTEST_OPERATORS_EDITORIAL=1`
alongside `NIS_PLAYTEST_OPERATORS=1`. Existing accepted, visible recorded actions
map to category IDs `funny`, `scary`, `unusual`, `spectacle`, and `team`.
`scary` is a reserved mapping for authority-driven anomaly/creature events;
this slice does not add a source for either in Operators. A genuine camera
handoff earns `team` only if the recipient accepted a nearby offer and was
inside the previous holder's recorded clear frame. It ends that take normally.

NIS Tube reads optional sealed `clip.edit = {counts, bonus, combo?}`, and
review-only `result.editing = {counts, bonus}`. Count only original events;
award at most one combination per clip and each combination once per round.
Two original visible actions must occur within three seconds: stunt/reaction
+8, cooperative reaction +6, or door/reaction +5. No filming scoreboard or
new identities/coordinates in team results. Raw frames and events are still
sent only on existing private clip pull; no new endpoints, tracks, recordings,
or per-frame fields. The same six clips / 16 events per clip and the optional
2 MiB LAN archive cap apply. Legacy archives remain legacy; restore of an
editorial archive requires retaining the flag. Coverage does not include a
rendered or mobile test. The loopback protocol probe
`node tools/check-operators-editorial.mjs 4771` uses accepted team clap and
consented camera transfer in the authored school.

Optional editorial goals use the same team-size-specific views threshold.
After a sealed success, a rematch adds two distinct original categories;
the next successful rematch needs three original categories and at least
one combination. The third stage caps progression; a miss retries the
same stage. No phase, stage, or score is changed by clip views or reconnects.
NIS Tube reads optional `target.categories` / `target.combinations`
from the stable per-round target. Legacy views-only targets are unchanged.

### First Scary source: the school mimic (Wave 17)

Explicit private LAN host opt-in: `NIS_PLAYTEST_OPERATORS_SCARY=1` alongside
`NIS_PLAYTEST_OPERATORS=1 NIS_PLAYTEST_OPERATORS_EDITORIAL=1`. Reuses the existing
Chaos mimic's surveyed floor, sightlines, fictional appearance, rate and student
rig. After the normal 45-second delay, one accepted emote by a fresh visible
teammate can roll the rare cue (12%, once per round). No new NPC, item physics,
sound, media permission or public mode. Solo Horror Director remains separate.

Live `game.operatorsApparition` is visible only in the eligible witness's
private snapshot. It has a fictional pose, gesture, appearance and expiry,
never a source ID/coordinates. The VHS camera records it only if the holder
is that witness, the cue is active and the lens sees the fictional figure.
Two adjacent clean samples within 350 ms award one 35-point `creature`
event; an isolated sighting can appear in footage but is worth no points.
`scary` results still use only original sealed events. No live coordinates
or scores appear in team summaries.

NIS Tube may decode optional `frame.apparition=[x,y,z,yaw,seed,gesture,elapsedMs]`
on the same private clip request; it is not an actual media track. Recorded
frames play the same model/gesture in the detached replay scene. Missing
or >350 ms stale evidence yields no apparition. There is at most one
real occurrence, at most 2.4 s per round and 125 ms samples; the existing
archive/clip caps still apply. Same-map restore keeps the sealed clip and
consumed-roll flag only, never restarts a live cue or restores a source/witness.
Rematch clears the consumed flag. Chaos defaults are unchanged.

`node --test test/operators-scary-real.test.js` runs two actual loopback
clients on the pinned school. A deterministic chance in the test permits
the real placement/visibility logic without a 45-second wall-clock wait.
The test is not proof of browser visual acceptance or natural appearance rate.

### Personal contribution (isolated authority contract)

After final review, `metaprogressionResult(room, playerId)` returns
`{round, qualifiedClips}` only for that camera operator's own sealed clips.
Each clip contributes at most once and must contain an original recorded
comedy, apparition/anomaly or accepted prop-motion event. Door operation,
camera transfer, unsupported stunt signals, empty/repeated footage, views
and playback requests do not qualify. The count is derived from the same
bounded sealed archive after restore and is absent before review or after
rematch. No coordinates, identities, event details or score are returned.
The method is not callable by clients, is not in snapshots, and does not
itself award experience or bind a profile; deduplication of any eventual
award belongs to the authority-side consumer.

### NIS Tube: sealed checkpoint consistency

No playback payload or public protocol version change. Within one clip,
`events` remain timestamp-ordered from the beginning of the take to its
duration. `original`, `score`, simulated `views`, and any editorial
counts/combination are authority output, not inputs to NIS Tube or
independently writable profile data. On restore the authority validates the
bounded event records and re-derives the seal in capture order, including
the original-event deduplication shared by all clips in that round.
Inconsistent checkpoints fail closed; compatible version-1 clips retain their
scores. This is a consistency check on trusted room storage, not an
authentication mechanism for external archives.

A school `stunt` can represent a supported-to-air-to-supported pose sequence
accepted against the school geometry. It is not evidence of authoritative
physical impacts, throws, or ragdoll falls, and remains ineligible for
personal progression. No client can submit a scored film event directly.

### NIS Tube: private LAN session highlights (opt-in)

Set `NIS_PLAYTEST_OPERATORS=1 NIS_PLAYTEST_OPERATORS_HIGHLIGHTS=1` on
the local LAN authority. The flag is off by default and not registered with
the public Worker. Review snapshots on that authority may include
`game.operators.sessionHighlights = {best, recent}`. Older viewers can
ignore this additive field; the existing `result.bestClip`, play command,
clip data and fetch rate limit are unchanged.

`best` is null or `{clip, score, simulatedViews}` for the current round.
It is determined by the authority from sealed takes with at least one
original recorded contribution: actual comedy, witnessed apparition/anomaly
or accepted furniture motion. Rank by score, then simulated views, then
earliest take. Housekeeping-only footage and unsupported stunts never become
a session highlight. Send `{type:"operators-play-highlight",round}` as a
current admitted member in review. The authority chooses the clip (there is no
client clip override) and sets the existing shared playback state; request the
tape privately through the existing `operators-clip` path.

`recent` contains up to three qualifying prior rounds, oldest first, each
with only `{round, score, simulatedViews}`. No historical frames, clip IDs,
coordinates, account or player identifiers are retained here. It survives a
local checkpoint restart and is cleared when the rematch crew changes, even
if only one member leaves. Historical tape playback is not offered. Prior
version-1 saves without recaps still restore, and disabling the flag removes
the extension without changing current-round playback.
