# Recovery Wave 4 — closed LAN playtest

## Scope and dependency boundary

Baseline: `main` at `9eed7947300b06a1a3b86c0b6bd365cac60286f4`.
This branch is independent of draft #204 (atmosphere), #205 (technical
foundation), private Wave 2 assets and draft #206 (Hunt). Nothing here approves
or merges those changes. No public service, map export, art assets, opt-in
flag defaults, or room protocol number should be changed by this playtest.

Single-author areas: Chaos (contest rules/presentation); Operators (capture
contracts, phone/replay integration); Seek (search/role rules/presentation).
The integrator owns `tools/lan-server.js`, `room-service.js`, `lan-room.js`,
`room-hub.js`, conflict resolution and the local-only admission contract.
Independent review and browser QA do not author the reviewed runtime.

## Local route / локальный запуск

Run from this branch in a verified Node environment:

```sh
npm ci
NIS_PLAYTEST_RECOVERY_W4=1 npm run lan -- --rc07 --loopback
```

Open the printed local URL in two browser profiles. Use the normal mode
list, create a room in one profile, then join its code in the second. Keep
both tabs visible for rendering comparisons. The flag is ignored for shared
Wi-Fi and the external dev socket. On opted-in loopback, all three affected
modes require the matching client, including reconnects; ordinary Hunt and
the normal server remain compatible. Omit the flag to switch back to the
existing rules. Stop the test server after each session.

В двух профилях браузера открой локальный адрес из терминала. В первом
создай комнату, во втором войди по её коду. Чтобы сравнить с прежними
правилами, перезапусти локальный сервер без переменной
`NIS_PLAYTEST_RECOVERY_W4`. Это не публичная beta и не изменение Worker.

## Acceptance, not just compilation

For each mode record exact build, route, player count, seed (when available),
configuration, first meaningful action, rule clarity, outcome and rematch.
A screenshot, synthetic fixture and real two-client always count as different
kinds of evidence. Record actual player actions rather than claiming a full
playtest for spawning alone. Legacy Internet is a separate compatibility
gate; the public service is not a Wave 4 test server.

`HUMAN PLAYTEST PENDING`: measure first action without explaining the
controls, note dead time and decisions, ask whether players choose their own
rematch. No rollout or accidental promotion of unverified mechanics.
