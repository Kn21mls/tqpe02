# Wave 23 — spatial lighting laboratory (separate review)

Wave 22's B/C grading is **not approved** and is not used here. This experiment starts from the unchanged shipping AgX, exposure and assets. Existing PNG atlas and projected floor irradiance remain as local bounce: the baseline uses all of it; test looks suppress part of the old bake only in a surveyed volume and reconstruct direct light using actual fixture positions, orientation, cones, falloff, BRDF and depth occluders. No Blender, exported geometry, material colors, menu, server or collision changes.

| Look | Scene light |
| --- | --- |
| Original | Unmodified stock lights and probes. |
| A / Realistic Fluorescent | Two broad, nearly neutral cold fixtures, softer pool edges, about half of the original bounce. |
| B / Liminal Night | One live moderately cool fixture, darker but nonzero indirect light, broad unoccupied area. |
| C / Analog Horror | Narrow warm pool offset from a much weaker neutral fill; light changes where surfaces face the fixture, not a global tint or exposure grade. |

A and C use up to two 512×512 depth shadow maps; B uses one. Recovers hard geometry occlusion from solid walls/door leaves/fixed furniture and the diagnostic pupil; transparent glass is not treated as solid opaque geometry. Low-cost ambient is still projected from the old horizontal bake, **not** a new vertical lightmap, indirect path tracer or ambient-occlusion bake. Existing baked specular reflections are separate; the experimental direct light and close fixture emission fade when the corresponding corridor light switches off (same-floor matching). Stock reflections can retain a residual image of a panel, and detached moving prop shadow casts have not been verified. Moving outside the five surveyed volumes restores stock lighting. Volume transitions can be visible; do not treat this as a full-school production solution. Extending to the full school should first profile a rebake of per-circuit indirect irradiance and fixture shadow maps from the existing geometry.

## Play and reproduce

1. Run the normal build and serve its built directory on loopback. Open `http://127.0.0.1:4795/?schoolLightLab=fluorescent#play`, or replace with `liminal`, `analog`, or `baseline`. Choose Solo Free Play.
2. No query, any nonloopback host, Multiplayer, Solo Hunt, Potato and a different map digest do not enable the effect. No save data or gameplay is changed.
3. For exact visual comparisons run `CHROMIUM_EXECUTABLE_PATH=/path/to/chromium node tools/check-school-light-lab.mjs http://127.0.0.1:4795 ../w23-light-media`. Starts the actual built game with normal mode selection, uses one independent camera and fixed pupil sample, captures the real WebGL canvas and logs resolution/FOV/exposure and draw/triangle totals including extra passes. Positions and looks are listed in `school-light-lab.js`.
4. The dedicated lamp-off raster holds view, exposure and ambient fill constant; only one real source is turned off. Node tests cover matching of the game corridor's existing fade signal, cross-floor rejection, graphics gates, and flag/output restoration.

Hardware FPS and Safari are **not verified**. Draw/triangle totals indicate work, not FPS. The graphics experiment remains local, requires separate owner selection and must not be cherry-picked into the combined playtest until accepted.

## Same-camera raster review

The comparison consists of 24 actual game rasters (6 views × 4 presets), 624×325, 72° FOV, Low with effects disabled, fixed 0.8 camera exposure, identical world coordinates within each comparison. The mean absolute RGB change across whole images was 4.9–12.9% for A, 7.8–13.3% for B, and 4.2–10.9% for C. In the A lamp-off control it was 6.06%, with one remaining spot. These are raster differences, not an artistic score.

A is the closest direction to the new reference (readable floor, mostly neutral light, contact at feet) but its hard brightness hierarchy creates isolated bright floor pools, not continuous plausible bounced illumination. In this exact implementation the corridor is an open hallway, not the photo's narrow locker passage; do not infer the shot matches that geometry. B blacks out too much of the staircase/classroom; C reads as obviously warm stage lighting in places rather than merely an analog camera texture. Do not enable any by default. Comparative captures and a fixture-control pair remain reproducible with the command above.

For the corridor, A adds 344 draws and 1.87 million submitted triangles including shadow passes (1,571→1,915 draws; 2.97M→4.84M triangles). In a lighter view, the staircase, A changes 89→313 draws and 0.56M→2.26M triangles. Treat this as an **offline look reference**, not a default rendering plan; a precomputed directional/occlusion solution is a better next experiment before device testing.
