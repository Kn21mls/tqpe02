# NIS Files · Web visual comparison

The reference is Three.js r171 at `5a0236056f3a1e3761ae5f8da28018ca75f3bc62`.
The Godot 4.8 baseline is `migration/godot4` at `6c5140f181f08ef5df3de101ddb6619ef5e9612c`.
Use the Solo map served by /room-305/, SHA-256
`dd9b24c8d628e0aac8775b1f3d6ed13881e957d46869c39babedc2abccd8f5da`.
The package retains RC07 in its name. The separate v91 map lacks the same 305 bindings.

## Launch on macOS

Open `godot/tools/parity/Playwright.command` from Finder in the logged-in desktop session,
or run `zsh godot/tools/parity/Playwright.command --three` from the repository root.
Use `--godot` for an existing release export in build/godot/web.
The launcher uses a disposable Chromium profile, Node, npm and Python 3.
It needs loopback ports 4692 or 4693. A sandbox that cannot register a macOS
GUI process or listen on loopback cannot run the launcher. Reinstalling the
browser does not grant these privileges. No system security changes are needed.
Run npm run build after updating the Three.js sources.

## Automated comparison

The Godot Web parity workflow builds an ordinary release, then runs separate
jobs for Three.js, the original Godot revision and this branch. Download
the visual-qa artifact and open index.html next to its image directories.
For a local comparison from the repository root on Linux use the pinned
engine and templates documented in ENGINE.md.

```sh
npm ci
npm run build
npx playwright install chromium
python3 godot/tools/install_engine.py
python3 godot/tools/build.py import
python3 godot/tools/build.py test
python3 godot/tools/build.py export web
python3 godot/tools/parity/export.py
node godot/tools/parity/capture.mjs
node --test godot/tools/parity/report.test.mjs
node godot/tools/parity/report.mjs
```

Open build/godot/parity/index.html. The optional before folder comes from
the pinned baseline job. Keep only matching revisions in a comparison.
The injected camera runs in a disposable export and a browser-local bundle.
No camera control endpoint is shipped in the release.

## Interpretation

views.mjs holds world-space eye and target positions in glTF metres,
Y up, local forward −Z. Both clients use vertical FOV 72°, 640 × 360,
Medium, Solo Free. Static checks suppress HUD, body, and recording effects.
The 305 switch-on shot has no original Godot counterpart. There is no
verified cafeteria anchor. Keep that coverage gap explicit on map updates.
The report uses luminance SSIM in 8 × 8 blocks and RGB PSNR and MAE over
the full image. Heatmaps show absolute RGB error. No image alignment,
histogram matching, exposure fitting or cropping is performed.

The moving gallery sample measures 24 render-loop intervals after warmup,
without readback. Different hosted workers and asynchronous render queues
make these diagnostic numbers unsuitable for hardware FPS claims.
The release smoke uses the real menu and pointer lock. Verify hardware,
touch, two clients, VHS and long play sessions independently before release.
