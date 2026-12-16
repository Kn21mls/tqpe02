# RC07 map loading candidate

Start at `/welcome.html?mapStream=1` and click the existing **Play** link.
The unflagged Solo path, root multiplayer, room invites and production
release remain separate.

## What streams

An immutable gameplay mesh core retains the original accessors, UVs, IDs,
world positions, collision and baked-light inputs. Original texture detail
is fetched by conservative world-space receiver bounds, starting around
the spawn and then following the player. Same-source small previews cover
distant surfaces in the interim. This is texture-detail streaming, not
geometry chunking. The legacy full GLB is not a second download after the
core starts.

For the cloud build, raw source GLB size is 18,557,200 B. The verified
core is 10,912,244 B, and the sixty exact upgrades total 8,099,172 B.
At the atrium, 20 m protection gives 16,052,466 B before initial control
including the manifest; about 3.00 MB of original textures follow. Total
map bytes, including the temporary previews, are 19,047,897 B. These are
file sizes, not HTTP transfer or time benchmarks. Baked lighting hashes
and exact unsafe-to-degrade images are retained.

## Acceptance and rollback

- Build, `check:dist`, `check:map`, tests, and content checks for the core
  and exact originals. Whole content-addressed files use immutable cache;
  the manifest and transport fragments revalidate because layout may change.
- Compare cold and warm on the same host/render path from click through
  actual movement. Track first rendered frame, phases, bytes, long tasks,
  memory when available, and image fidelity at identical camera positions.
  Linux WebKit is not native Safari. A software-rendered result does not
  predict any specific GPU.
- Verify real controls at the spawn, cross-floors, doors, 305 and return;
  test a failed asset, retry, exit and re-entry. Do not promote on unit
  tests or smaller payload alone. Rollback is the existing unflagged path
  with unchanged map/manifest/lightmaps and no Worker protocol update.

## Optional visual-geometry sectors (Recovery Completion)

This **separate, opt-in Solo Free RC07 candidate** expands the three
decorative receivers from Recovery Wave 1. The exporter works offline
from the hash-verified Room 305 build inputs already in Git. It does
not need a Blender source and does not modify the authoritative map,
baked lighting, original materials, room landmarks, Worker or protocol.
The default build still produces just the existing texture-detail path.

```sh
npm ci --ignore-scripts
NIS_GEOMETRY_PILOT=1 npm run build
NIS_GEOMETRY_PILOT=1 npm run check:dist
python3 server.py --host 127.0.0.1 --port 8080 --no-browser
```

Play at `/room-305/index.html?mapStream=1&mapGeometry=1#solo` on that
loopback server. For the texture-only baseline remove just
`mapGeometry=1`; for the full GLB baseline use `?mapStream=0#solo`.
This setting is not a substitute for full-map gameplay acceptance.
Switching to Hunt reloads the normal scene; rooms never use these assets.

- Stable render bindings are pinned to exact RC07 mesh/primitive/material
  slots plus a release digest. Collision keeps every original oriented
  face and retains the source objects, BVHs, props, doors and cover IDs.
  Indices of welded position-only collision vertices are not render IDs.
- Instead of one school-wide foliage box, thirteen foliage sectors and
  the three existing decoration sectors own 416,096 original triangles.
  Proxies stay visible at distance and during failed fetches; original
  normals and positions return up close. Doors, lights, furniture,
  textures, windows and architectural structure are not substituted.
- Only one geometry fetch/decode is active; at most six native sectors
  and 4.5 MB of native index and attribute backing buffers stay resident.
  The largest emitted sector actually accounts for 3,477,502 decoded
  bytes and 714,140 transport bytes. Generated proxies and authoritative
  collision are permanent and outside that resident-detail cap. Total
  browser heap and GPU memory are separate measurements.
- Direction and floor proximity govern prefetch. Leaving cancels an
  in-flight sector or evicts its detail after a short grace period;
  returning reacquires it. Hash checks and bounded retries retain a
  proxy rather than disabling collision or hiding gameplay. An invalid
  optional manifest or initial proxy falls back to the existing core.
- This is not a startup-network win: core plus proxy is 11,263,212 B
  vs 10,912,244 B for texture-only (apart from manifest and textures),
  and native detail totals a further 2,132,472 B on disk. Fetching
  interests selectively does not imply lower p95, fewer draw calls or
  better GPU frame time; compare those separately.
- Export uses the lockfile-pinned MIT `meshoptimizer@0.25.0` Node-only
  encoder/simplifier ([upstream](https://github.com/zeux/meshoptimizer/tree/v0.25)).
  The preinstalled Three.js Meshopt decoder does not encode or simplify.
  No new encoder/wasm dependency reaches the client; the runtime uses
  Three.js's existing GLTFLoader/Meshopt decoder.

Transport recovery can be replayed with
`node tools/check-geometry-transport.mjs` after the candidate build.
The harness uses real local HTTP responses and GLTF decoding with synthetic
time/positions: three intentionally corrupted replies preserve the proxy, a
subsequent valid package attaches, cancellation leaves earlier detail intact,
eviction frees it without moving collision, and a poisoned manifest uses
one verified V1 core. It does not measure browser FPS or real walkability.
