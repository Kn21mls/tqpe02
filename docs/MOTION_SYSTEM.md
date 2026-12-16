# Motion and feedback: Godot UI

The loading page and native game do not share a router. The Web shell reads the initial Godot canvas announcement to remove the loading overlay and focus the canvas. [Anime.js Scope](https://animejs.com/documentation/scope/) owns the finite still-image and handoff fades. Both reduced-motion settings and background-tab visibility disable unnecessary handoff motion. The engine handles the selected mode, rooms, game, focus and preferences. No menu animation postpones confirmation or eats a second click to enter Free.

In Godot, room joins are gated while a request is active. Errors are explicit, lobby fields survive a return, and Free errors can retry. UI sounds play only after input, on separate mixes, and stop on focus loss. A keyboard focus tick, a relay for a change of view, and separate confirmation/error cues convey input feedback without layering over original foley.
