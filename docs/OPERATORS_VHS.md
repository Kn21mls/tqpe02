# O2-17 / O2-43: Operators VHS contract, v1

Tracks [#29](https://github.com/Kn21mls/tqpe02/issues/29) and [#54](https://github.com/Kn21mls/tqpe02/issues/54). O2-18 and room 305 are separate; this implementation has no hardcoded map coordinates.

- Authority owns `createOperatorsRound(teamIds, monotonicNow, {visible})`; use the room's **accepted camera poses** only. The pose includes world-space lens XYZ, Three.js yaw and pitch in radians. Visibility must include walls/doors; default is deny. Remote actor XYZ is also supplied at lens/eye level. Recording is game-state only.
- Member actions: `record`, `stop`, `offer(targetId)`, `accept`, `claim`, `play(clipId)`. Camera handoff is consensual, range-limited, and rechecks visibility at acceptance. Dropping the holder safely stops their clip, preserving it if long enough.
- Only trusted gameplay systems call `signal(kind, [x,y,z], time)`. Supported signals: anomaly, creature, stunt, comedy. Visibility, distance, viewing direction, and a cooldown decide whether a signal scores. No socket event may invoke `signal` directly.
- Per-member `snapshot(id)` is a UI-agnostic state contract. Review summaries expose score and simulated views. A shared playback anchor `view.at` uses the same relative clock as `now`; renderers sample `sampleOperatorsClip(clip, roomNow - view.at)`. Clip data is only for round members in review; no early clip/actor dump. Future transport should fetch individually and avoid placing frames in recurring snapshots.
- Budgets: 2–4 players, 3 minutes per round, 6 clips, 24 seconds per clip, up to 8 samples/sec, 16 noteworthy events per clip. No free-form event payloads, raw media, or persistent storage. NIS Tube can use the summary/clip API without running scoring in the UI.

The engine and automated simulation tests are implemented. Operators is **not advertised in the lobby** at this milestone: LAN/Worker glue, trustworthy live lens poses and signals, playback renderer, and NIS Tube markup remain to be integrated. No camera/screen/microphone permission is used. Design, live menu and map assets are unchanged.

Tests: `node --test test/operators-round.test.js`.
