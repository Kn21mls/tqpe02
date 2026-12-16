# Godot 4.8 stable

The project pins the standard Godot editor build `4.8.stable.official.6b1d9928d` and matching `4.8.stable` export templates from the [official Godot 4.8 release](https://github.com/godotengine/godot-builds/releases/tag/4.8-stable).

| Official asset | SHA256 |
| --- | --- |
| `Godot_v4.8-stable_linux.x86_64.zip` | `df6cc1aa1dab73ae61bfe9607a4cbcd8e9d8312f1c2792bc7234c2c3bb3b8893` |
| `Godot_v4.8-stable_export_templates.tpz` | `b8469c093e25fab3b78c8e3e12474cd962550116ba363eac7bb83adc9c730c78` |

## Clean checkout

Run from the repository root on Linux x86_64 with Python 3.11 or newer, `curl`, FFmpeg on PATH, and Node.js 22. Allow a few gigabytes for the complete official template bundle, imported assets, and exports.

```sh
npm ci --no-audit --no-fund
python3 godot/tools/install_engine.py
python3 godot/tools/build.py import
python3 godot/tools/build.py test
python3 godot/tools/build.py export all
```

The installer verifies both archives against the release's SHA256 values before extracting them. It keeps downloads, the editor, and templates under the ignored `build/godot-engine/` directory by default. Use `--editor-only` for import, tests, or editor use without exports. Pass `--toolchain /absolute/path` to both scripts to use a different Linux toolchain location. The build script uses the toolchain's `data`, `config`, and `cache` directories as separate XDG roots.

Import builds the local source assets, runs the school, actor, and recorded-foley generators, and invokes `godot --headless --path godot --editor --import`. Before tests and exports, the builder checks the generated pack hashes against the school manifest and checks the actor and menu outputs. Tests run the Hunt, Free interaction, room, patrol, render budget, touch input, camera response and authoritative spawn fixtures plus the Boot scene smoke in fresh Godot processes; these are not full rendered playthroughs. Pass `test --suite boot_smoke.gd` (or another fixture name listed by `test --help`) for a focused check. The builder fails on nonzero exit or reported engine/script/shader errors. Use `python3 godot/tools/build.py run` to launch the game locally with a display.

On Windows or macOS, use the corresponding standard editor from the same official release. Set up a [self-contained editor](https://docs.godotengine.org/en/stable/tutorials/io/data_paths.html#self-contained-mode) in a writable project-local toolchain directory and put the verified template bundle's contents in its `editor_data/export_templates/4.8.stable/` directory. Pass `--godot` with the editor executable path before the subcommand. Linux CI cross-exports all four targets.

## Export artifacts

| Target | Output under `build/godot/` |
| --- | --- |
| Web | `web/index.html`, JS, WASM, menu `index.pck`, `rc07-shared-<sha256>.pck` and `rc07-solo-<sha256>.pck` |
| Linux x86_64 | `linux/NIS-Files-linux-x86_64.tar.gz` |
| Windows x86_64 | `windows/NIS-Files-windows-x86_64.zip` |
| macOS universal | `macos/NIS-Files-macos.zip`, ad-hoc signed for testing |

Use `export web`, `export linux`, `export windows`, or `export macos` to build one target. Pass an unused directory via `export all --output /absolute/path` for a new set of packages. Each target includes `SHA256SUMS` for its exported files. Linux exports get a short headless start on Linux x86_64 before packaging.

### Web: menu first, map on Play

Use `python3 godot/tools/build.py export web` (or `export all`) to build the split release. The helper calls the pinned editor's [PCKPacker](https://docs.godotengine.org/en/stable/classes/class_pckpacker.html), sorts the verified RC07 entries and packages the same imported textures and binary buffers used on desktop. It embeds the exact lengths and SHA-256 digests in the menu PCK. It then starts Godot headless against the isolated exported PCKs: the map must initially be absent, wrong sizes/digests must fail, the shared pack must load its textures and buffers without Solo, and all Solo buffers must verify after the second mount. An incomplete export fails before the staged directory moves to its final path. The ordinary **Web** preset remains self-contained for the editor's Run in Browser; **Web (split)** needs the build helper. Native clients keep the map in their local package.

- The menu still includes all five Living School views. Only entering a game requests the shared map from the page directory. Free Play and local Hunt also request the Solo changes; online rounds never request them. Within one tab verified mounts survive menu returns and rematches. A failed transfer returns to the menu; Play retries the missing pack, bypassing a damaged cached response. Closing the tab releases the temporary files.
- This is **mode-level download deferral**, not per-tile networking. The zone manager still controls residency inside the game. Compare menu transfer, Play-to-ready, total cold transfer through first entry, and same-tab re-entry separately; smaller startup bytes alone do not establish higher FPS or faster first play.
- Serve the entire Web directory atomically, including the two digest PCKs. Send PCKs as `application/octet-stream`; the digest filenames permit immutable caching. Revalidate the HTML, JS, WASM and `index.pck`. Keep the previous build's digest files available while older tabs may enter a match. The local preview server demonstrates the headers; `node godot/tests/preview_split_http.mjs` checks them on loopback.

Serve `web/` as a unit for local browser testing.

```sh
python3 -m http.server --bind 127.0.0.1 --directory build/godot/web 8080
```

Open `http://127.0.0.1:8080/` in a WebGL 2 browser. The [single-threaded Web export](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html) avoids requiring COOP/COEP. Serve WASM as `application/wasm` and keep the generated filenames together. The preview server can also serve the generated files and relay rooms from the matching **local** LAN service; do not point it to production.

```sh
node godot/tools/preview.mjs build/godot/web  # http://127.0.0.1:4690/
# In a second terminal (with Playwright Chromium installed):
node godot/tools/smoke_web.mjs http://127.0.0.1:4690/
```

To use system Chromium, set `CHROMIUM_EXECUTABLE` to its absolute path. If its headless GPU backend fails, set `NIS_WEB_SOFTWARE=1` to run SwiftShader; that run cannot establish hardware FPS. The probe records WASM and PCK downloads, menu, Free Play keyboard movement, and pause/resume mouse capture; screenshots plus JSON are written to `build/godot/web-smoke/` by default. For startup only, pass an output directory followed by `--boot-only`. This is a Chromium smoke, not browser parity, an exact A/B benchmark, or a substitute for inspecting screenshots. Windows/macOS launches, physical phones, Safari and full multiplayer playthroughs require separate tests. CI validates and packages candidate builds without deployment. Only private repositories upload downloadable CI artifacts; the public repo does not publish game packages before acceptance.

## Local multiplayer test

The network profile uses the matching RC07 server collision and room protocol. Start the original service in loopback-only test mode:

```sh
env -u NIS_DEV_ROOM_SOCKET_URL NIS_PLAYTEST_RECOVERY_W4=1 \
  NIS_PLAYTEST_SEEK_SEARCH=1 NIS_PLAYTEST_STATIONS=1 \
  node tools/lan-server.js --loopback --rc07 --zones  # port 4682
```

W4 enables Chaos Circuit and the Operators assignment/replay contract. The other two flags opt into Seek Search and Hunt station variants. A no-gate server is not equivalent. Native uses `http://127.0.0.1:4682` for those rooms. For the browser, serve the export through `godot/tools/preview.mjs` so requests and the WebSocket share the preview origin. The plain static server above is sufficient only for offline play. No public room service or deploy is needed for these checks. `godot/tests/room_pair.gd` checks the protocol; `godot/tests/room_game_pair.gd` exercises two live sessions without a rendered menu. For two separate headless processes joining through the menu, run `GODOT=/absolute/path/to/godot node godot/tests/room_boot_pair.mjs hunt` (also accepts `seek`, `chaos`, or `operators`). These checks do not replace two rendered clients starting and finishing a match.
