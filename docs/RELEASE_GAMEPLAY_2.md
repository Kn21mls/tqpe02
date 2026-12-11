# Gameplay 2.0 — release review / готовность к выпуску

**Preview/LAN only. Это кандидат, а не публикация.** The implementation
allowlist is the exact [#125 tree at `74b924ff8ea2ec66fe2e017c1053d3e8150c0031`](https://github.com/Kn21mls/tqpe02/commit/74b924ff8ea2ec66fe2e017c1053d3e8150c0031).
A release RC adds these notes and a local QA helper without adding gameplay or
changing a feature flag. Record and verify its actual final SHA separately; generated site
builds include their source identity. No merge, deployment, promotion, origin
change, or production migration is authorized by this document.

## Что изменилось · RU

- Свободная игра, Охота, Хаос и Прятки остаются доступными по прежним правилам.
  В Хаосе в совместимом LAN проверены эстафета, доставка ящиков, командный счёт
  и реванш. Старый клиент не вытесняет живое соединение в раунде доставки и
  не расходует билет возврата; классический раунд остаётся совместимым.
- В Прятках ищущий получает обновления предмета только в прямой видимости.
  Если игрок за стеной, его поза и положение удерживаемого предмета не
  раскрываются через события или снимки предметов. Вход в укрытие освобождает
  удерживаемый предмет; случайная анимация не выдаёт ID укрытия.
- Исправления принятого падения, подъёма и переноски остаются в базовой линии.
  Grip 2 с двумя точками хвата доступен только по явному плейтест-флагу
  `?grip2=1`; совместный проход мебели через дверь не принят. Оформление,
  меню, Hero и выпущенная геометрия школы не меняются.

## What changed · EN

- Free Play, Hunt, Chaos, and Seek keep their established paths. Compatible LAN
  clients have checked Chaos checkpoint relays, team crate delivery, shared
  scoring, and rematch. A stale client cannot replace the active delivery
  connection or consume a reconnect ticket; classic play remains compatible.
- Seekers receive authoritative prop updates only in sight. The item snapshots
  and events do not disclose a hidden holder's pose or held item. Entering a
  cover releases carried props, and incidental cover motion does not reveal
  the cover ID to the seeker.
- The accepted fall, recovery and ally-carry fixes remain in the baseline.
  Two-point Grip 2 remains behind explicit `?grip2=1` playtest opt-in; ordinary
  co-op furniture passage through a door is not signed off. Hero, entry/menu
  styling, and the shipped school geometry are outside the change.

## Exact allowlist / Точный состав

| Slice / Срез | Decision and boundary / Решение и предел |
| --- | --- |
| `fd955128056ec9eaf56187bc4ee006792fed75ed` → `74b924ff8ea2ec66fe2e017c1053d3e8150c0031` | Old **source** baseline → only approved candidate code tree, with unchanged model pin `6dc2485afc94…`. This is not a public Cloudflare deployment ID. Existing stable gameplay in this tree is not repicked from its old drafts. |
| Solo and established multiplayer rules | Keep default paths. Exact candidate Solo map, W and Q smoke passed; existing local compatibility and mode matrix are in [Wave 10](PLAYTEST_GAMEPLAY_10.md) and [#125](https://github.com/Kn21mls/tqpe02/pull/125). No fresh public-play or physical-phone acceptance is asserted. |
| Chaos relay, crates, reconnect | Keep the previously integrated subset, including `26172bc088267dbaf4c9bc6406198a99d2abd57e`. Two rendered LAN clients previously saw an ordinary crate action, score and rematch; the entire route was not walked uninterrupted. Advanced rounds need the matching client and authority. Classic remains the mixed-version fallback, not a guarantee of restoring in-progress delivery under old code. |
| Seek privacy only | Allow the exact server slices `305e78c` and `9cdbf0e` (off-view item filtering, drop on hiding, incidental cover motion filtering). Actual bag: two independent local sockets on `74b924f` showed visible → real-wall-hidden actor and item absent → visible again. That is transport/geometry evidence, not a rendered grab. Do **not** add inspection or decoy playback to this release from the mixed #115 branch. |
| Existing recovery, carry, and experimental gates | Keep those already in the base. Do not enable Grip 2 by default, waive co-op traversal acceptance, or include #124's doorway fixture as a gameplay change. Verify current packed collision and source as a matched pair. |
| Exclusions / Не включать | Pending Hunt tasks/handoff/noise/sight changes; Operators record/replay; active Seek cover inspection and anonymous sound; stair/gym trials; lobby mimic and Progression/XP. Keep their own PRs/issues open. Local workshop evidence is not a public rollout gate. |

Visual evidence of a feature outside the allowlist does not add it. In
particular #115 has a rendered local V decoy proof with a running WebAudio
context, but that behavior is not enabled by the approved base. #123's real
22-node stair authority path and CI do not establish a normal keyboard
descent. #124 contains only a test fixture; the rendered test stopped before
a completed carry through the doorway.

## Incremental PR audit / Что изменилось в списке PR

GitHub open-PR inventory on 2026-12-11: **53 open**, versus the **51**
already individually covered in [Wave 10](PLAYTEST_GAMEPLAY_10.md).
The exact additions are [#124](https://github.com/Kn21mls/tqpe02/pull/124)
and [#125](https://github.com/Kn21mls/tqpe02/pull/125); no previously listed
number disappeared. This is an inventory delta, not a fresh audit of 53 diffs.

- **Verified candidate / Проверенный кандидат:** #125 is the exact implementation
  base, not work to merge into itself. #122/#108 and the other previously
  verified ancestors are already represented. Do not re-merge their heads.
- **Historical/duplicate / История и дубли:** retain the Wave 10 classifications
  for those unchanged groups; older PRs that supplied an integrated slice are
  not automatically wholly equivalent, closed, or safe to re-merge.
- **Blocked/excluded / Блокеры и исключения:** #124 adds only the four-case real
  Rapier doorway fixture. Two rendered setups opened the leaf but did not
  complete furniture acquisition and passage; no normal-path geometry defect
  was established. The exclusion for #123 and for isolated experiments remains.
  Do not close a PR or issue based on draft green checks or partial evidence.

## Rollback and data / Откат и данные

Follow the [Worker release runbook](WORKER_RELEASE_RUNBOOK.md). Before a
separately approved deployment, record the ***actual*** active Cloudflare
deployment and Worker version, Vercel production deployment, then-current
`main`, map pin and packed collision hash. Do not deploy if an earlier
version cannot be selected or if new-mechanic matches are still active.
Use a quiet window. Leave names, bindings and migrations of Durable Objects
unchanged. Never delete or rewrite Durable Object storage as part of rollback.

- **Room storage / Комнаты.** The completed isolated Workerd check was
  `fd955128` → `74b924f` → `fd955128` using one temporary local database and
  two existing tickets in **classic Chaos**. Tickets, team roles, the active
  round and monotonic tick survived both restarts. A nonzero score was not
  exercised. It is not evidence about an active public Durable
  Object, public version, private production data, or restoring an active
  delivery/Grip 2 round under old code.
- **Device storage / Данные устройства.** A separate in-memory fixture used
  the exact old and candidate modules with their identical pinned map:
  chalk saved by old was readable by new; chalk saved by new was readable
  by old. A mismatched map read no drawings without erasing valid saved
  drawings. One basketball best advanced from 3 to 4 and remained 4 on the
  old reader; custom `use` and `emote` key bindings survived the round trip,
  and an unrelated new-device key was preserved. No real browser storage
  was read or modified. Preview and production origins do not share
  localStorage; this does not promise export/import or server account sync.
  Do not advise clearing browser storage to roll back.
- **Public account data / Данные аккаунтов.** The public API and portal
  implementation are unchanged from `fd955128`; no production DB migration
  or production account inspection was performed. Reproduce the local
  device fixture using `node tools/check-device-storage-compat.mjs PREVIOUS_CHECKOUT WAVE10_CHECKOUT`
  with the exact two source pins above and the candidate dependencies installed.
- **Abort / Стоп.** Stop the rollout if opening, private admission, reconnect,
  roles, score, privacy, map pin, or packed collision unexpectedly regress.
  Code rollback is not a data rollback. If both layers are affected, follow
  the runbook’s controlled restore (confirmed Worker version, then confirmed
  frontend deployment). Verify the actual post-restore versions with ordinary
  private-room clients, not only a preview or a green build.

Required before a real release: exact-head green `verify` and `worker`,
map / deterministic build / packed map checks, compatible old/new private LAN
and local Worker checks, a verified rollback destination for both hosting
layers, and explicit owner approval. Review this allowlist before changing
any default, network capability, or included PR.
