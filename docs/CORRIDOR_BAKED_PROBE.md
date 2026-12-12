# Night Shift: offline corridor depth experiment

This narrower follow-up to the Wave 23 lighting lab replaces two local real-time shadow maps with an **18 KiB two-channel depth texture**. A deterministic offline BVH ray bake against the exact shipped school GLB records the nearest architectural depth for two surveyed emitters (18,432 rays, 96² samples per emitter). The game does one bounded comparison against that depth with four samples per contributing lamp, at most two lamps, only inside the corridor region. Horizontal and vertical material faces respond to their real normals, distance and occlusion. The existing baked indirect lighting and floor reflections are the base; no exposure, authored geometry, material color or physics changes.

- Try ordinary Solo Free Play on a loopback build: `?schoolLightLab=baked#play`. No query, other hosts, other map, other modes, multiplayer and Potato are unaffected. Outside this one corridor, or if the optional texture fails to load, the baseline is restored. The diagnostic lamp-off comparison changes one source only, and the runtime uses the existing same-floor lamp-fade weights.
- The removable baked input covers **fixed architectural material classes only**. Doors, glass, lockers/loose props and actors are not baked occluders. No dynamic cast shadows or new player material lighting. There is no remaining benefit outside the surveyed volume, and this is not a whole-school lightmap/indirect-light replacement.
- Reproduce: `node tools/bake-corridor-static-probe.mjs --check` checks exact bytes against the shipped GLB. Run `node tools/check-corridor-static-probe.mjs http://127.0.0.1:4893 out` from a normal built loopback host with Chromium configured via `CHROMIUM_EXECUTABLE_PATH`.

## Real raster and cost

Seven captures through the actual Chromium WebGL game, same camera within each view, 624×325 / 72° / Low effects off / 0.8 exposure. No shader or page errors. Raster differences: baked vs baseline 3.08% corridor, 3.66% corridor facing the diagnostic pupil; controlled one-lamp off changes 2.43%. These percentages are mean absolute RGB changes over full frames, not a visual acceptability threshold.

| View | Stock | Dynamic A | Baked depth |
| --- | --- | --- | --- |
| Corridor draws | 1,571 | 1,915 | 1,571 |
| Corridor triangles | 2,974,179 | 4,844,161 | 2,974,179 |
| Pupil view draws | 1,612 | 1,972 | 1,612 |
| Pupil view triangles | 3,147,511 | 5,021,365 | 3,147,511 |

The extra live shadow passes are absent; the new shader still does additional fragment work and texture reads. No physical FPS, GPU duration or Safari claim. The corridor now has a softer patch of lamp falloff without the dynamic A hotspot; the exact shot remains an open hallway, not the owner's narrow locker corridor. Broad wall bounce, pupils, furniture and full-school coverage are unresolved. Keep the mode off by default.
