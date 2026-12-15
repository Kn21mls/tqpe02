# Recovery Wave 1: technical preview

**Not an authorization to merge.** The technical preview is compared with main `9eed7947300b06a1a3b86c0b6bd365cac60286f4`. It does not change the public Worker, the network protocol, the map pins, the published geometry, or existing mode availability.

## What changed

- Cancel the suspended first-person reach animation when an actual cover exit completes. Preserve ordinary door reaches. In a room, wait inside the locker until the authoritative private snapshot confirms exit; timeouts leave the player inside and allow another attempt.
- Preserve the signed opening direction of Legacy and RC07 door leaves in room snapshots, including a close and reverse re-open between deliveries. Repeated identical snapshots do not restart the animation. Independent hinges stay independent.
- Explicit loopback LAN no longer enumerates system Wi-Fi adapters. Ordinary LAN still does. The optional diagnostics script reports map and nav-cache identity; static proximity is not proof of walkability.
- Optional **RC07 Solo Free** geometry pilot for two untextured signs and one small foliage group. The bootstrap keeps the precise collision triangles and independent entity state in the original coordinates. Close to a zone, a verified GLB supplements a simplified distant proxy and is disposed after leaving. One visual request is active at a time, movement may prefetch; missing detail leaves the proxy. No gameplay gate depends on a visual asset. This is only a pilot and it does not partition the whole school.

## Try and roll back

```sh
npm ci
NIS_GEOMETRY_PILOT=1 npm run build
NIS_GEOMETRY_PILOT=1 npm run check:dist
python3 server.py --host 127.0.0.1 --port 8080
```

With no other server on that port, open `http://127.0.0.1:8080/room-305/index.html?mapStream=1&mapGeometry=1#solo`. Normal RC07 continues to use its existing route. For a same-environment V1 comparison remove only `mapGeometry=1`; for the pre-streaming path use `mapStream=0`. The dedicated Git branch can generate the pilot on Vercel Preview, but an explicit runtime flag is always needed. Production builds do not need the pilot files. To roll back the draft, use the base commit on a disposable checkout; no migration or Worker changes are needed for this comparison.

```sh
npm run check:map
npm run build:arena
npm run test:api
node --test test/*.test.js
node tools/recovery-wave1-inventory.mjs
node tools/check-loopback-lan.mjs
```

## Release blockers

- The legacy and RC07 network arenas still have a hard ±22 m navigation boundary. Independent geometry probes found clear room beyond the cap; do not remove validation or expand pins before a candidate nav graph is exercised in all room modes, e.g. doors, floors, Hunt AI, Operators, reconnect and safe spawn. Ordinary Free/Hunt Solo movement uses a different path and entered the adjacent gallery in the baseline.
- The pilot keeps existing collision detail and is not a whole-map FPS fix. Initial core + proxy is 10,995,460 B vs 10,912,244 B for V1, before the manifest. No startup-network improvement is claimed. Weak physical hardware FPS, full-map transitions, long-run residency stability, and mobile acceptance are not established.
- Fixes for missed signed updates are not a door-authoring overhaul. One authoritative close-through-furniture path and a rare failed cover entry after authoritative reservation remain separate issues. No expansion of raw production capabilities was performed.
