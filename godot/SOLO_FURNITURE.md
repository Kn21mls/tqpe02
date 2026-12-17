# Solo furniture: one authored sofa

This slice moves the existing 40 kg red sofa of the current school map in **Solo Free Play**. No Blender source, geometry pin, shared room collision, room protocol or server is changed. It does not add an extra prop to the school.

- Aim at the sofa and press E (Use on touch). Press it again to release.
- The existing movement controls push, pull or slide the sofa. The player's speed is capped by the object's weight while gripping; sprint and jump are unavailable until release.
- R turns the object with bounded torque; Shift+R reverses. Walls and the player can obstruct the rotation. The sofa is a rigid body, not moved by setting its position. Touch can grip, move and release; dedicated touch rotation and wrist IK are outside this slice.
- Opening item selection, taking cover, pausing, leaving or losing valid reach ends the grip. On release the object is allowed to settle under its own friction. It does not persist after the session or synchronize with other players.

The Solo generator moves 3,610 already-authored triangles from two static visual tiles to one prop, removing the 1,483 exact old collider triangles from those tiles. Ten low-complexity convex components are built from the authored parts for the moving body only. Other Solo modes reconstruct the original static triangle shape; the room profile does not mount this feature. Keep the previous and new world packages separately content-addressed. Export using newly generated packs to include the sofa; reusing the previous release's immutable packs intentionally leaves the feature unavailable.

Verification: import using the pinned engine, then run `node godot/tools/world-check.mjs` and `python3 godot/tools/build.py test --suite solo_furniture.gd`. The tests compare static visual/collision ownership and exercise E, physical movement, rotation, a solid obstruction, pause, exact non-Free collision and the room exclusion. This is covered by an automated engine fixture with a known good starting pose, not a full matched browser recording or mobile acceptance. General furniture, movable hiding spots, co-op grips, full Ragdoll/carry and multiplayer remain separate.
