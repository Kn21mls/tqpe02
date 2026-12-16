# NIS Files — школьный архив

UI-only iteration on the published Godot R3 build (`cdd3a03`). The follow-up explicitly narrows the original *Ultimate Experience Overhaul* to interface design. No world, player rig, room protocol, collisions or gameplay lighting are shipped here.

## Art direction

The source Codex conversation compared three interface prototypes: *After the Bell* emphasized empty space and direct entry; *Class Register* tested an indexed paper form; *Observation Post* tested camera metadata. The user's review rejected the cream dossier/picture composition as a promotional landing page. It is not shipped. The replacement takes the behavior of an old disc's chapter menu rather than the shape of a modern website: a full-frame empty school, small direct labels and one position marker. Settings remain operational controls, not fictional lore.

- No dossier blocks, fake timestamps, permanent REC, tape noise or overlays over critical text. The foyer reuses the existing game frame outside 305; NIS Files is a small wordmark.
- Main Godot UI owns navigation, input and settings. The Web loader only owns download, recovery, fallback link, and handoff.
- Free starts directly; Hunt retains solo/room; other modes retain lobby. The classic online path is available from both the menu and the Web lobby.
- Settings, roles, lobby, roster, help, pause, results and load failures have readable dark UI. Touch, item wheel, station and HUD use quiet, solid surfaces.

## Motion & audio

[Anime.js Scope](https://animejs.com/documentation/scope/) limits the finite foyer entrance to one image fade and a single transfer. After the real Godot first frame it cleans up and hands focus to the canvas. Browser reduced motion suppresses the introductory animation. Operational progress and Retry remain native HTML. Godot selection and room commands don't wait on visual transitions. UI clicks and PA acknowledgments are original procedural one-shots; independent UI, ambience, effects and music settings are preserved.

## Reproduce

From the repository with imported assets and dependencies:

```sh
python3 godot/tools/build.py --toolchain ../engine test
python3 godot/tools/build.py --toolchain ../engine export web \
  --world-release /path/to/published-r3-web --output /path/to/archive-export
node godot/tools/preview.mjs /path/to/archive-export/web
```

Both RC07 PCKs are copied from one previously verified release, checked against the file-name SHA-256, mounted and content-verified by Godot. This prevents an unrelated re-bake of cover metadata. World, game camera, and original foley are preserved. Do not push any rollout to production without explicit approval for this revision.

### Panel revision: frame hold

User feedback on the chapter-menu preview identified flat dialogs and apparently unlit fixtures. An independent same-scene check showed that the lamp pixels were immediately as bright in the live scene as in R3; the pause wash, not the light data, was the regression. The revised pause and dialogs preserve the camera frame outside the hardware-style panel. The screen inside each panel describes a real operational state (frame hold, waiting for players, result, interrupted startup) rather than invented camera timestamps. IBM Plex Sans Condensed and Plex Mono are redistributed unchanged under the accompanying SIL OFL.
