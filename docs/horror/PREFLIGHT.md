# Psychological Horror V3 — preflight and ownership

**Baseline A (published/control):** `9eed7947300b06a1a3b86c0b6bd365cac60286f4`. GitHub confirmed current main at intake. Wave 6 checked the public release; this preflight did not repeat the exact production deployment-fingerprint check.
**Baseline B (experimental A/B):** `e14ed3e2137466140fa8d43eb8c5b624c8fd1b2e`, tree `9386e5ad3b0b1cd673635550229cc549bd442b4f`. This is #209, exactly 14 ahead / 0 behind A on intake. It is a **NO-GO** engineering candidate, not a production release. Compare B vs the V3 candidate on identical pins and settings; compare A separately when discussing public behavior. Don't attribute the B–A difference to V3. A clean B build completed on the cloud computer; this is not a live browser baseline or new artistic acceptance.

| Profile | mapVersion | GLB SHA-256 prefix | Uncompressed authority collision SHA-256 prefix | Scope |
| --- | --- | --- | --- | --- |
| Legacy | `6dc2485afc94` | `d61c2ff1fe8c` | `3a31a9c78ecf` | Default Legacy authority; production scope must be independently confirmed. |
| RC07 | `93dc77f6a176` | `dd9b24c8d628` | `64f96dfaf446` | Existing Solo runtime, optional RC07 LAN/private worker. Four authored playback seats do not prove the room route. |

Manifest pins came from `dist/school-map.json`, `dist/room-305/school-map.json`, `internet/assets/pin*.json`; do not substitute `SchoolWalk.blend`. Both manifests advertise six spawn anchors: atrium, glass gallery, lounge, physics room, information centre and ground floor. These anchors are **not a list of traversable zones or room boundaries**. Only RC07 adds the 305 Operators review anchor and four authored seats. Nav/collision/lightmap must stay profile-matched. `audio-zones.js` classifies acoustic conditions (open, gym, stairs, room, atrium, corridor), not map ownership or a full game-world accessibility catalog.

Existing implementation inventory:
- **Calm Free:** ordinary school, materials and working lights; Solo source `solo.js` installs the existing `horror-director.js`, `unknown-student.js`, corridor light cue and their audio hooks. The director gate is Solo, not LAN/network/school lobby; keep it. Existing directed state uses camera, quiet time, motion and eligibility. Nonvisual, local atmosphere must not claim to be a recorded/network event.
- **Audio:** `school-audio.js`, `audio-spatial.js`, `audio-zones.js`; already has a shared output, gain settings/intensity, positional listener, surface contact, simplified occlusion and ballast controls. Add no parallel AudioContext. Verify spatial delivery from audible play/capture; source inspection cannot prove sound quality.
- **Hunt:** `hunt.js`, `hunt-search.js`, `hall-monitor.js`, current station/cover authority. Already has route/search, obstruction checks and reduced capture. #209 carries a narrow Solo RC07 door-patrol bridge and confirmed cover ownership, **not the full unapproved #206 station redesign**.
- **Modes:** Chaos, Seek and Operators in #209 carry distinct explicit loopback-only W4 prototypes; normal rooms remain stock. No promise of remotely reachable backend on the hosted preview. Keep score, cover privacy, multiplayer movement, public Worker and input unchanged in this branch. Do not return Survival/Escape.
- **Geometry/performance:** RC07 stream artifacts build successfully; selected three-zone opt-in Wave 1 pilot wasn't accepted in #209 and is not general runtime streaming. Do not treat an optional pack being emitted as evidence that players can walk every zone or its life cycle is verified. Do not modify Living School or switch on the auditorium screen. Auditorium gameplay and acoustics still count as coverage if reachable.

| Owner | Scope / files | Boundary |
| --- | --- | --- |
| Mentor / Astra Max | M01–M12, A–E contract, normal school look and evidence plan | Read original sources privately; no copied assets, coordinates or private narrative in Git. |
| Presence / Astra Max | `solo.js`, director, observer, A/B/C; reusable event-local eligibility | Use common timing/state instead of multiple schedulers; only solo Free local A/B/C; no Hunt AI, shared runner or replay changes. |
| Hunt & Sound / Astra Max | `hunt.js`, existing acoustic hooks, D/E; `school-audio.js` same mixer | E's acoustic hook and A share envelope API; no network protocol task/score changes or gameplay unlocks. Preserve authored activation/capture controls. |
| Reviewer / Astra Max | Review exact build and baseline with matched routes; recommend fix, recheck | No code ownership, source observations separate from player experience; report HUMAN-PENDING explicitly. |
| QA / Sol High | Build receipts, browser A/B, seeded technical QA, frame and audio comparisons | Record synthetic v human / natural v dev trigger / ref versus full hashes, network mode and exact device. |
| Coordinator / Sol High | preflight, dependency gates, route matrix and ownership | No runtime edits. Presence owns the shared `tour.js` bridge. Hunt requests any bridge changes from that owner. Root owns integration and release boundaries. |

## Baseline and release prerequisites
1. Use a separate local `feature/psychological-horror-mentor` worktree at pinned B. First capture the ordinary A/B route without artificially triggering rare events. Use one foreground renderer per performance test, same browser/preset/DPR/path/position and audio mix. Don't compare the W6 multi-renderer stress result to a single-renderer run.
2. Start on the existing geometry, no redesign or export. Record map render+collision+nav+light identifiers, approved room reachability and applied effects; the exact GLB pin is not a physical walk-through.
3. Preserve current main, production, Worker, aliases, manifests and dependencies. No Codex/Work. Never move shared branch refs, public deployment, or relaxed room bounds to make a QA case look green. V3 patches should remain separable from the NO-GO parent.
