# O2-19: authority boundary for LAN progression

Optional diagnostic for **local LAN School Chaos** only: `NIS_PLAYTEST_PROGRESS=1 npm run lan`. Disabled by default, disabled when the LAN server proxies another authority, never enabled by production Worker and not part of the offline profile. This is the server architecture slice; there is no new score-screen UI or online award.

Only a valid server-accepted Chaos panel contribution is counted. On a normal timed finish eligible contributions produce one fixed per-peer receipt (5 preview XP, another 5 if the accepted team result wins). The personalized final snapshot carries only that player's immutable `game.roundReceipt` (schema 1, `scope: "lan-preview"`, mode, round, server-generated opaque receipt UUID, reason enum, preview XP). Client actions cannot submit awards, amount, or eligibility. Late viewers, AFK and duplicate commands produce no extra reward. No awards for quit/abandoned results, stale rounds or public services.

The UUID stays identical through snapshot retries and differs between peers and rematches, so a future presentation can avoid duplicate displays. Receipts stay private in a disposable map keyed by the server's live game object. A rematch does not carry them across, service restarts do not preserve them, and the client must not merge them into the local achievement ledger. If durable accounts are added later, persistent per-match idempotency and authenticated identity must be designed separately.

## Durable progression boundary

Authority checkpoints deliberately exclude this preview ledger. Restoring a legitimate final round recovers the score and seat through the existing ticket, not a receipt or an XP balance. A future durable account path needs authenticated server-owned player identity, trusted completed-round evidence, and an atomic uniqueness constraint on authority match identity + recipient + award; never replay a localStorage key, preview snapshot, reconnect ticket, or client-provided score into a persistent grant.
