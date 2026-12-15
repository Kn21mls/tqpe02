# Recovery 3 / G05: Solo Hunt stations

**Prototype only, on main 9eed794.** This changes the existing Solo Hunt, not the
school model, network station layout, Worker, quest quota or game clock.

Previously Solo independently sampled wall hits around visual spawns. A valid
wall did not imply a usable path in the monitor's graph. On the packaged maps
the old three candidate groups had 1/3/2 candidates; neither candidate in the
last group was within 0.7 m of a graph node at the sampled 1 m front offset.
That is an AI coverage warning, not proof that a human could not reach them.

Now the Solo start samples a 1.5 m grid on accepted nav-v1 nodes. A socket
needs a supported, near-vertical wall, corner clearance, stable footing, clear
two-way sight rays and a standing 0.30 m capsule. The box back clears the wall
by 0.02 m. The route from the start must also pass capsule sweeps. Up to 12
shared search passes prune blocked candidates, not the gameplay graph. Failure
to find a complete trio stops entry with a localized explanation; it never
silently reduces the quota. There is no access test based on visible chunks.

Initial seed 0–99, then +1 modulo 100 per Solo replay, shared with the objective
owner. The existing debug snapshot exposes that number and selected socket IDs
only in Solo Hunt. Candidate sets use at least 16 navigation steps between
approaches (8 m lower bound) and 6 m between centers. Prefer a first walk of
at most 14 m, a split into opposing directions and, only when certified, a
second level. These are playtest hypotheses, not an approved balance change.
The static guidance tree follows certified paths between stations. Away from
the tree there is deliberately no direction claim. A newly moved obstacle can
still require a detour. Player movement, door operation and proximity checks
remain authoritative for the actual interaction.

Run `node --test test/hunt-layout.test.js` against the bundled assets. On the
current geometry, 100 seeds selected 100 different trios on each map from
13 RC07 and 16 Legacy Solo sites. Each selected socket passed the actual
`taskAt` query. Tests sweep every selected route from the start and between
paired stations both ways. These are geometric checks, not human playtests.
Current verified stations all share the starting level; no second-floor claim.

The first survey is synchronous during loading, cached for rematches. A
preliminary independent Node cloud measurement was ~393 ms RC07 and ~720 ms
Legacy on cold runs. This is not a browser FPS or startup guarantee. Weak-device
load timing, real crossings during a chase, dynamic barricades and final
multiplayer validation remain separate acceptance gates. Do not copy these
client-selected positions into network rooms: an online change must use
server-owned, versioned station IDs and a compatible map contract.
