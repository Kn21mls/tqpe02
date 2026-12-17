# Motion and feedback: Godot UI

The loading page and native game do not share a router. The Web shell reads the initial Godot canvas announcement to remove the loading overlay and focus the canvas. [Anime.js Scope](https://animejs.com/documentation/scope/) owns the finite still-image and handoff fades. Both reduced-motion settings and background-tab visibility disable unnecessary handoff motion. The engine handles the selected mode, rooms, game, focus and preferences. No menu animation postpones confirmation or eats a second click to enter Free.

In Godot, room joins are gated while a request is active. Errors are explicit, lobby fields survive a return, and Free errors can retry. UI sounds play only after input, on separate mixes, and stop on focus loss. A keyboard focus tick, a relay for a change of view, and separate confirmation/error cues convey input feedback without layering over original foley.

## Foyer timing and gameplay motion
- The loading still fades once (180 ms); the visible bar retargets its scale (125 ms) while the percentage and accessible value update immediately. The first Godot frame takes input on the same tick; the now-inert overlay fades for at most 150 ms. Switching reduced motion on or hiding the tab settles an active handoff rather than deferring removal to another visit. No global gameplay animation depends on Anime.js. See the official [Animatable](https://animejs.com/documentation/animatable/) and [Scope](https://animejs.com/documentation/scope/) APIs.
- Native first-person gait, bob and footstep cadence use collision-resolved horizontal displacement. Moving into a wall cannot keep playing the walking loop. Backing up reverses the authored local walk/crouch gait. Airborne one-shots hold their last pose instead of restarting in long falls; distinct land gestures still play. The rig meshes, capsule, authored resources and verified locker view are unchanged.
- Reduced motion disables the menu's drift and makes inspection an immediate camera cut; normal framing uses a short, interruptible damped blend without delaying play.

Focused checks: `node godot/tests/foyer_motion.mjs` (compiled shell in Chromium with fixture Godot callbacks); `godot --headless --path godot -s res://tests/locomotion_contact.gd` (real Player and collisions), `camera_response.gd` and `locker_play.gd` remain additional native gates.
