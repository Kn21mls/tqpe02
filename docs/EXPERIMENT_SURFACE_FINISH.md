# Wave 23 — local material finish comparison

The shipped map has specific authored finishes. The current client already adds directional film reflections to glass and floors, baked irradiance to most objects, an existing granitic grain texture and a procedural 60 cm ceiling joint. Surface Finish Lab does not replace their artwork, textures, lightmaps, lighting, composition, geometry or physics.

## What changes

A single deterministic, tileable 128² RGBA height/finish texture is generated from local code. The independent fields are painted plaster/fiber, stone aggregate, wood fibers and directional brushed metal. Their means are recentered to preserve the original palette at a distance. A single linear sampling per affected fragment modifies the stock albedo and local roughness. A bounded surface-gradient bump perturbs the original surface normal without a tangent buffer or a second normal texture. It has object-space anchoring (particularly important when doors or desks move), explicit texture gradients, and mipmaps. One original furniture mesh and material stays one mesh and material. The new program cache key composes with the original light and panel pass shader identity.

- Paint has finer roller texture and pores; mineral ceiling tile stays visibly distinct from walls.
- Polished stone has mottling and local roughness underneath existing ceiling-panel reflections; no new baked light or fake contact shadows.
- The existing color of oak doors and school desks is preserved, with longer fibers and visible grain instead of flat plastic. Hall maple keeps its existing albedo and receives a smaller variation.
- Selected known existing metal details receive directional brushing. Authored alpha and transmissive glass are deliberately unchanged, since the current pane paths are tightly coupled to visibility and Potato performance.

## Verification

Build then serve `dist` on loopback. Enter Free Play as usual with `/?finishLab=1#play` to opt in. Omit the parameter for the untouched default. The lab must match the exact map independently of protocol or other experiments. It never changes LAN/internet settings. If Potato or another mode is selected within an opted-in session the shader hooks are restored to their stock material functions and the experimental texture is released from the renderer. No shader or texture is installed in a Potato-only or network-only visit. Do not use the opt-in build as a physical-device performance baseline.

`CHROMIUM_EXECUTABLE_PATH=... node tools/check-surface-finish.mjs http://127.0.0.1:8878 /tmp/nis-finish-shots` copies the live game camera at the same FOV and render buffer, and takes pairs with the original stock shaders and the experimental shader hooks. The live game camera, player visibility, per-frame statistics, physics and lighting are restored when a shot completes. For each pair the capture checks unchanged draw and geometry counts and actual different pixels. The classroom wide view is separate from the desk close view (the latter's center ray hits the real shipped `desk_laminate` top, above floor `floor_f1`).

This is a UX/visual experiment, not a physical FPS claim. Texture budget is 64 KiB base / 85.33 KiB with mips, plus one texture per opted-in WebGL renderer. Shader instructions and GPU timings can still change even when draw/triangle counts do not. Readback measurements include software rasterization, synchronization and PNG compression, so they are not frame timings. Safari, motion stability at grazing angles, color/quality judgment and weak school laptop timings remain acceptance gates.
