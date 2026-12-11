# Experimental local lighting: corridor + classroom

**Isolated experiment, not for integration or deployment.** Original bake,
textures, GLB, exposure/AgX, transparency, lamps, hallway-light anomaly,
collision and all output-pass choices are unchanged. No new lights, textures,
renderer passes or artistic assets. On a normal URL the optional shader is
not installed. Playable look changes require localhost + exact pinned map +
Solo Free Play, and remain neutral outside that mode.

Open one of these loopback URLs and choose Free Play:

- `/?lightingProbe=baseline#play`: unchanged radiance, neutral probe.
- `/?lightingProbe=fluorescent#play`: slightly cooler existing bounced light.
- `/?lightingProbe=tungsten#play`: subtly warmer existing bounced light.

Removing the query restores the uninstrumented build baseline. The two
feathered masks are limited to the upper-level approach looking toward the
atrium and a nearby existing classroom (verified `room_class` floor). The
ceiling panel shaders, specular/glass behavior and VHS grade are not
replaced, and no navigation, interaction, or camera behavior is changed in
normal play. The fixed capture camera is a debugging operation, not a new
view mode; the player's pose does not move.

## Repeat a controlled capture

Build, serve `dist` on localhost, then run
`CHROMIUM_EXECUTABLE_PATH=/path/to/chromium node tools/check-local-lighting.mjs http://127.0.0.1:8877 ./lighting-shots`.
The tool loads Free Play and captures the actual game canvas at two fixed
camera poses, each neutral/cool/warm, with fixed Low settings and VHS off.
It compares draw calls and triangles across each trio and checks shader
errors. No screenshot timing or SwiftShader result is evidence of physical
FPS, visual accessibility, or Safari behavior. The captured images are
separate artifacts; they do not belong in Git.

First check whether the warmer classroom softens the contrast too far
and whether the colder approach reads as weak fluorescent lighting
rather than a blue filter. Compare doorframe edges, graffiti/patterns,
floors, legibility in deep shadow and the dimming anomaly by normal
controls on a real device before choosing a direction.
