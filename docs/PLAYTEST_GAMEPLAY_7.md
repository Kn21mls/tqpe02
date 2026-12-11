# Wave 7: playtest checkpoints and acceptance

The published Wave 4 checkpoint stays at `fd955128`. The complete Wave 6
playtest stays at `370c88b` ([#106](https://github.com/Kn21mls/tqpe02/pull/106)).
[Stable candidate #108](https://github.com/Kn21mls/tqpe02/pull/108) combines
only the verified Wave 5/6 baseline fixes, not the Wave 7 experiments.
It passes 278 Node tests, map/build/dist, reproducible arena and local
Worker admission. Two rendered Chromium contexts confirmed LAN fall and
get-up on the authored school through normal controls. It is not production.

| Track | Isolated PRs and entry | Evidence / remaining gate |
|---|---|---|
| Physics | [#113](https://github.com/Kn21mls/tqpe02/pull/113); open private LAN Chaos with both clients on `?grip2=1`. | Rapier on the real sofa covers two surface contacts and movement in four directions. Two rendered clients entered and reached the piece; verified joint input still needed. Use a light item afterwards to check the old controls. |
| Hunt | [#107](https://github.com/Kn21mls/tqpe02/pull/107) and separate stacked [#111](https://github.com/Kn21mls/tqpe02/pull/111); enter Hunt or use matching LAN to hand off an opened lid. | Server checks classification, one award, eligible helpers and rematch clearing. Successful browser puzzle completion and two-person handoff are unverified; leave independent. |
| Chaos | [#112](https://github.com/Kn21mls/tqpe02/pull/112); use matching LAN and start/rematch until the seeded trial bag picks delivery. | Two real sockets confirmed authenticated crate delivery and single score with authored pickups; Rapier exercised grip, movement and drop. Both rendered clients and phone hardware still need a run. |
| Seek | [#115](https://github.com/Kn21mls/tqpe02/pull/115); test a carried prop with and without a wall between hider and seeker. | Authority fixtures verify no unseen prop position/owner in seeker packets, positive visibility, and release on cover entry. Browser visual acceptance remains separate. |
| Operators | [#114](https://github.com/Kn21mls/tqpe02/pull/114); matching LAN with `?operators=1`. | Real-school rendered host plus guest socket confirmed entry, capture and review; two sockets checked bounded lens samples, visibility, consent and shared playback. Separate browser smoke rendered the recorded lens on the actual school. The replay does not reconstruct historic furniture, doors or avatar animation. Not advertised publicly; Worker restore is not a release claim. Neither mic nor screen is recorded. |
| Free Play/progression | [#110](https://github.com/Kn21mls/tqpe02/pull/110); `?localProgress=1&obstacle=1#play`. | Device-only one-time achievements and derived XP, not an account or online authority. Do not submit these values for online achievements. |
| Horror | [#109](https://github.com/Kn21mls/tqpe02/pull/109); `NIS_PLAYTEST_MIMIC=1 npm run lan` in matching Chaos lobby. | One fictional, visibility-gated walk, crouch or turn rather than a broadcast of player paths. Remains off by default; atmosphere requires playtest. |

Before production, run the actual matching client/Worker compatibility gate.
Local workerd passes, but on this run the public Worker responded to HTTP
while the cloud WebSocket test could not confirm private round admission.
The most recent verified production workflow on Wave 4 skipped Worker upload.
Keep production unchanged until that gate is independently confirmed.

Map, Hero, main menu and artistic design are unchanged. See
[DESIGN_CONTRACT.md](DESIGN_CONTRACT.md). Drafts are labelled by actual evidence;
a unit pass, real sockets, browser UI and physical device are different gates.
