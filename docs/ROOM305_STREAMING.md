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
