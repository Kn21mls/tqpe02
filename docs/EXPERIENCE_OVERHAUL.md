# NIS Files — школьный архив

UI-only iteration on the published Godot R3 build (`cdd3a03`). The follow-up explicitly narrows the original *Ultimate Experience Overhaul* to interface design. No world, player rig, room protocol, collisions or gameplay lighting are shipped here.

## Art direction

The source Codex conversation compared three functioning interface prototypes: *After the Bell* emphasized empty space and direct entry; *Class Register* tested an indexed paper form; *Observation Post* tested camera metadata. The final revision combines one evidentiary game view with one practical archival index. The school is recognizable, the recorded view is empty, and the machinery is just ordinary enough to be unsettling. No paper-tape decorations, fake timestamps, constantly running REC/glitch, VHS over labels, glass cards, or AI-generated images.

- Paper inventory, ink, restrained oxidation. Type: Fira Sans and condensed display (SIL OFL file distributed with the fonts). A numbered row is a real mode; a caption is a real in-game view. The Web foyer shows the existing capture outside 305.
- Main Godot UI owns navigation, input and settings. The Web loader only owns initial download, recovery, fallback link, and handoff.
- The five records still open the original mode routes. Free starts directly; Hunt retains solo/room; other modes retain lobby. The classic online path is available from both the menu and the Web lobby and is not marketed as a new Godot production backend.
- Settings, roles and lobby, roster, help, pause, results and load failures use the same archive document treatment. Important interactions remain plain language. Touch, item wheel, station and HUD presentation use unobtrusive solid surfaces; no scanlines added to gameplay.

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
