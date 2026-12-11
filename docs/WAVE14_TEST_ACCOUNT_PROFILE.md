# Gameplay Wave 14: isolated test-account profile

This draft depends on PR #118 private room and Relay progression. It does not integrate with Reports accounts, portal storage, LAN CLI, production Vercel or the public Worker. There is no HTTP route, WebSocket command, client token handler, real identity or data migration. Test profile access is available only in the in-process fixture when it injects an identity verifier and store.

## Account and settlement boundary

The Reports portal looks up a bearer against the stored token hash and exposes the account's own submissions and approved report points via `GET /api/me`; the room hub treats its own reconnect ticket as evidence of one temporary seat. Neither the ticket nor a name constitutes account authorization. Reports token values must not be handed to room code; Reports points and game XP remain distinct. Review was limited to source code; no credential or live account data was used.

A trusted test verifier resolves an opaque live test session to a synthetic `test:` subject. The in-process adapter binds that subject to the currently connected room slot only while a private room is in its first lobby. One subject per slot and one slot per subject per incarnation; the binding cannot be overwritten or retroactively made after a sealed round. Bindings live in the isolated account store, not gameplay checkpoints or snapshots. Reconnecting into the same seat does not accept an identity from a packet; reading a test profile still requires a separately active verified test session.

A canonical, timed School Chaos result and its validated contribution facts pass through one atomic store transaction with derived account increments. The exact room-incarnation/round/slot/kind/catalog-version source key is unchanged. The room's monotone highest sealed round blocks expired/replayed phases, including empty finals; a different room has a different incarnation. A write that fails before commit leaves both profile and sealed result unchanged. An interrupted normal round may be played/replayed from a trusted checkpoint and committed exactly once. Duplicate assistance, invalid outcomes and idle players do not grant anything.

The test database writes a detached snapshot, flushes a file and atomically renames it with a single writer. Restart, replay and failure before replace are covered; power loss, competing processes and production infrastructure are explicitly not certified. A deployment would need transactional concurrency, room-retirement/receipt retention, revocation and consent, abuse limits, and a separately reviewed mode-scoped handshake on the account side. The new adapter makes no public claims.

## Read contract for design (not wired to UI)

`readTestProfile(verifiedSession)` returns either no value (not authorized) or a plain read-only data view, `{version:1, catalogVersion:1, scope:'test-account', xp, level, achievements, unlockedTitles, stats, records}`. No account ID, room code, seat ID, binding, tickets or evidence is in the view. Use stable IDs in translation tables; unearned or unsupported modes should not display fake record values.

- `stats.chaos`: verified eligible normal rounds, wins, eligible Relay rounds and verified personal Relay clears. `records.chaos.bestRelayClears` is the highest verified personal clear count in one Relay round; no activity means zero and no earned title.
- A validated timed Chaos finish gives 5 XP, 10 if the contributor's team won. Levels start at 1 and rise each 30 XP (cap 10). Titles and achievements use the Wave 13 IDs, with no XP added for title unlocks.
- `profileAchievementCatalog` covers present registry modes with explicit status. Chaos entries can actually unlock in the fixture. Free Play, Hunt, Seek and Operators entries are reserved/`pending-authority`; nothing awards for those modes until mode-specific trusted, non-idle evidence is implemented. These placeholders are not a real progression feature for those modes; Survival and Escape are untouched.
- Cosmetic/emote integration can consume future, server-verified entitlement IDs as a separate primitive list. A presentation preference (selected cosmetics or emote) must be rechecked against that list by the authority; do not infer ownership from a title or allow any asset upload, artwork or live selection in this slice.

Verification: normal command stream through the arena hub and compact peer snapshots; first-lobby binding, fake/foreign session/ticket payloads, revocation, idle round, two independent room incarnations, restart from a real hub checkpoint, stale-round replay, title/record computation and atomic failure before publication. No browser or visual acceptance is claimed.

## Wave 15: test leases and fail-closed access

The injected verifier now returns `{id, subject, expiresAt}` rather than a bare subject. The verifier (not a client) issues and owns the opaque lease ID and expiry. The store retains the specific lease on a room binding so the same policy survives process restart. At the expiry instant the lease is inactive. `revokeTestSession(handle)` records a durable self-revocation marker for that lease. Revocation is only confirmed on a committed write; never report success for an unavailable store.

Profile reads check the verified fresh lease and revocation state; unknown, expired, revoked, unavailable or malformed data returns no view. A legitimate, newly issued lease for the same subject can view previously earned progress; revoking a lease does not wipe that account. An active room bound to an expired or revoked lease can still settle its independent temporary slot receipt, but cannot credit the account. There is no retroactive grant. Same-subject renewal is permitted only before the first round, with the existing out-of-band lobby hook. Old stored bare-subject bindings cannot credit profiles without that fresh authorized binding.

This fixture assumes a single trusted writer, stable absolute time and unique lease IDs. Durable revocation markers are not a production retention design. No real authentication, token route, room packet or public authority integration was added.

### Additive profile fields

`stats.chaos.recordedOutcomes` lists only actual contributed wins, losses and draws captured after the new outcome counters became available. The previous `eligibleRounds` and `wins` retain their historical totals. Do not compute a lifetime win percentage using these different denominators, or assume missing past categories can be reconstructed. No points or outcomes are awarded to idle guests.

`entitlementIds` is an allowlisted list of **symbolic design keys**, currently `emote.chaos-signal` after a verified Chaos victory and `cosmetic.chaos-relay-mark` after unlocking Relay Anchor. No equipment selection, artwork or extra XP is added. Consumers must not trust, persist or echo these fields as a new grant. Other modes still await authority-owned contribution evidence. No promise of multi-writer or production correctness is made by the single-writer fixtures.

## Wave 16: Hunt repair victory

The test-account authority now accepts one Hunt award type, `hunt-repair-quota`: an eligible student personally completes at least one server-validated panel (position/range and visibility, lid duration, exact switch order), and the team reaches the normal repair quota. Legacy quick-panel commands remain compatible for gameplay but are not evidence for this award. A fully accepted repair without a quota victory is not enough. Timeout, all caught and abandoned outcomes seal the round without a grant; a replay cannot replace that result or append contributors. Use the existing trusted first-lobby binding, current lease expiry/revocation checks and single-writer transactional store. Hunt does not add a private-profile field to any room snapshot.

The first eligible result grants 10 XP with the existing level curve, achievement `hunt-team-repair`, title `hunt-technician` and symbolic key `cosmetic.hunt-technician`. The private own-account view additionally supports `stats.hunt: {repairWins, verifiedRepairsInWins}` and `records.hunt: {bestRepairsInWin}`. These count only rounds qualifying for this award and aren't lifetime win/loss data. Absence means no authorized result is available, not an inferred zero. The award is bounded once per slot/round regardless of repair count; the repair count is only a stat. No access to real users, account authorization integration, other mode grants, art, public writer, multi-writer deployment or gameplay-balance changes.

Validated through actual server command handling, bounded test positions and controlled authority time: three completed repairs, normal quota victory, unchanged monitor balance, no credit for unvalidated early/wrong switches, legacy panels or a genuine modern Hunt loss, exact profile after restart and after a complete re-processed round. This is a protocol/authority fixture, not a player-facing network or browser acceptance test.

## Wave 17: Seek inspection win

The test-only account authority unlocks `seek-inspection-win` after a genuinely accepted, aimed and reachable inspection finds an occupied eligible hiding place, and the seeker then wins by catching all remaining hiders. Empty, poorly aimed or repeated inspections, idle timeouts, public rooms and proximity-only wins do not award XP. Existing fair rotation, room rules and cover privacy are unchanged. The server records only a count, not a hider identity, place, event or position. Neither player receives profile data in room snapshots. The original session lease, monotone sealed round and atomic account store rules apply; no first-time grant from a replay.

The private own-account view gets 10 XP from a qualifying round (unchanged shared level curve), achievement `seek-inspection-win`, title `seek-tracker` and symbolic entitlement `cosmetic.seek-track-pin`. Optional `stats.seek` contains `inspectionWins` and `verifiedFindsInWins`; optional `records.seek.bestFindsInWin` is restricted to those wins. It does not show historical or other players' achievements. The catalog also names candidate achievements for hider escapes, Free Play activity streaks and a team Operators screening; those entries remain `pending-authority` and cannot unlock. A mere connection, score claim or local record is not treated as an account achievement.

Verified through the actual server authority and compact snapshots with independent simulated peers: one occupied-cover catch, genuine ending, own-profile read, no identity or cover in settlement, legitimate repeat and restart without duplicate progress, and contact-only, idle and public controls. This is not a browser test or multi-writer production deployment.

## Wave 18: isolated Operators profile adapter

An explicitly injected test-only adapter consumes the Operators authority's sealed per-contributor `{round, qualifiedClips}`. A qualifying review grants 5 XP once per contributor (not per clip), `operators-accepted-clip`, and `operators-field-recorder`. Own-profile fields are `stats.operators.{qualifiedRounds,qualifiedClips}` and `records.operators.bestQualifiedClips`. No clip details, events, positions, or account data enter room snapshots. Empty reviews seal without grants; screening and views are not reward sources. The in-memory retry queue holds at most four previously sealed rounds; a new verified review is captured while earlier settlements recover, without using fresh client input. Final account records survive a store restart; restored room history cannot mint first credit. The focused fixture injects a sealed-result stub and verifies the adapter/ledger, not a live Operators/profile integration or production persistence.

The bounded retry queue can omit a later review if all four slots are occupied during a prolonged failure and the room immediately leaves that review. Production use needs durable intake and multi-writer transactional storage; the current single-process fixture does not certify concurrent writers. A separate local bridge check loaded this adapter with Operators authority commit `1caf9c2` in a fresh checkout: two actual sockets on the school fulfilled the genuine in-frame Scary clip, only the test recorder earned 5 XP, repeated ticks did not change it, and no account fields entered snapshots. That smoke check is not a permanent runtime connection. The symbolic entitlement is `cosmetic.operators-tape-seal`; no art or equipment logic was added.

## Wave 19: local multi-process validation

This fixture uses built-in Node SQLite on a private local directory. The
write lock is acquired before reading, so the room high-water mark, evidence
seal, lease checks and account update share one transaction. Two writers
racing the same review award once; concurrent reviews in distinct rooms keep
both updates. A killed writer's uncommitted result is absent after reopen and
the identical retry awards once. A reopened reader enforces the owner's
synthetic session and its durable revocation.

There is no public route, real identity, or runtime import. The single
serialized row tests the existing storage contract; it is not a production
schema. Production authorization, provider failures, network filesystems,
retention and pruning remain unverified. Use Node 22.13 or newer for the
built-in SQLite test.

## Wave 20: versioned owner view and rollback

Catalogue 2 keeps owner view version 1 and every XP threshold. Additive
levelProgress gives the current floor, next threshold (null at cap) and
remaining XP. Night School Veteran requires a Chaos win, Hunt repair-quota
win, Seek inspection win, and personally recorded qualifying Operators
footage. It never gives XP and never counts local Free Play activity. Legacy
verified mode aggregates count without rewriting data or replaying receipts.
A missing historical breakdown is not reconstructed from wins.

Synthetic rollout: run mixed-mode/owner/reopen tests; consumers accept both
catalogues and may ignore unknown IDs or absent levelProgress. Roll back
only the view code with the same store, never old evidence/high-watermarks
(the latter risks duplicate awards). Real accounts require a separately
approved identity binding, per-subject read access, transaction store,
retention and rollback. No production route or migration is introduced.
