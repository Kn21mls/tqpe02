# Recovery Wave 3: Hunt technical playtest

**Draft / independent foundation.** This is not the Wave 1 or Wave 2 merge, a map update, or a production release. Baseline: main 9eed7947300b06a1a3b86c0b6bd365cac60286f4. Map pins / Worker / public deployment are untouched.

## Try the candidate
- Local Solo uses the shipped RC07 map and Hunt menu entry. The Monitor is the existing bot, not a new character.
- Echo: remember the order of signs, then reproduce it. Lights: use the labelled change groups to light all three indicators. Mirror: choose the reversed sequence. E begins interaction; keys 1–3 or touch select; Escape or the leave button exits. Staged task progress can be resumed in the same round. The repeat prompt reveals Echo again without awarding progress. These are entirely fictional sign puzzles.
- To test the optional shared server stages against a private LAN session bound to your workstation: run `NIS_PLAYTEST_STATIONS=1 npm run lan -- --rc07 --loopback`. Both rendered players use the localhost address printed by the app; do not expose the local port publicly. Any peer missing required capabilities keeps the previous room behavior. Room timing and stages are validated locally by the authority, not trusted from a client. Standard localhost LAN without the opt-in, mixed capabilities and public Worker are not an upgrade path for staged repair. Room Hunt uses a human Monitor.
- No new dependencies or private reference assets. Use npm ci, npm run build, npm run check:dist and npm start for the ordinary browser build. Verify Node tests and the immutable map/arena pins before altering the controlled local copy.

## Checks and release limitations
- Station layout is derived from a supported part of the existing Solo graph and validated with a capsule path; seeded task combinations can vary without changing the manifest. The tested routes are not whole-map or multi-floor coverage. Only give arrow hints where the validated graph supports them.
- Solo Monitor avoids blocked routes and stale close range pursuit without ignoring physical visibility, support or cover. On losing a witnessed target behind a new obstruction, pursue bounded evidence, not the hidden player's location. This is a narrow gameplay/AI correction, not new balance certification.
- Private Hunt cover motions aren't broadcast as hidden knowledge; opening a confirmed hide releases held items at their existing world transform. Occupied/blocked exits and all #205 fixes are still independently scoped. Physical kitchen-sink testing and user acceptance remain needed.
- Benchmarks at a synthetic route and per-frame AI cost are separate from device FPS. Safari, phones, weak school hardware, end-to-end connected games, older public Worker staged behavior, all dynamic door cases and multi-floor chase aren't accepted simply because CI passes.
- To roll back this draft use the clean main base in a separate checkout, remove the local experimental flag, and stop the temporary room server; no database or production change.
