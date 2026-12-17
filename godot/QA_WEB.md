# Godot Web optimization: reproducible QA

Export and run on loopback using [ENGINE.md](ENGINE.md). Keep baseline/candidate runs serial, with the same Chromium binary, 1280×720 viewport, fresh browser profiles, map route and graphics quality. If no actual GPU is available, use SwiftShader **only** as a functional/profiling smoke. This is not a hardware FPS benchmark.

```sh
# Terminal A: serve ONE previously built Web export, then stop before serving the next.
node godot/tools/preview.mjs /absolute/export/web

# Terminal B (adjust Chromium path for your machine):
CHROMIUM_EXECUTABLE=/usr/bin/chromium NIS_WEB_SOFTWARE=1 \
  node godot/tools/smoke_web.mjs http://127.0.0.1:4690/ /absolute/qa/baseline

# For an optimized split-pack build, always check the behavior of the default settings:
CHROMIUM_EXECUTABLE=/usr/bin/chromium NIS_WEB_SOFTWARE=1 \
  NIS_WEB_EXPECT_DEFERRED='rc07-(shared|solo)-.*\.pck$' \
  node godot/tools/smoke_web.mjs http://127.0.0.1:4690/ /absolute/qa/default --warm-reload

# Separate fresh session for fixed Medium (100% 3D scale), to avoid attributing quality changes to optimization:
CHROMIUM_EXECUTABLE=/usr/bin/chromium NIS_WEB_SOFTWARE=1 \
  NIS_WEB_EXPECT_DEFERRED='rc07-(shared|solo)-.*\.pck$' \
  node godot/tools/smoke_web.mjs http://127.0.0.1:4690/ /absolute/qa/fixed --fixed-resolution

node godot/tools/compare_web_qa.mjs /absolute/qa/baseline/report.json \
  /absolute/qa/fixed/report.json /absolute/qa/default/report.json
```

- The script walks through the current UI with real keyboard/mouse events. It distinguishes HTML shell, the displayed menu, playable world readiness, post-Play resource wire bytes (same-origin browser timing; excludes the initial HTML document) and optional warm reentry. Render movement requires a change in a cropped map region, not simply a different HUD pixel. Asset postponement may improve the menu while increasing time after clicking Play; always report both phases and the total download.
- `--reject-solo-once` simulates one failed request to the local Solo pack (only the loopback preview is contacted). It verifies that no world is ready until the Play retry succeeds and the shared pack is reused. Treat this as **recovery evidence only**, not a cold timing sample.
- Frame intervals are a short requestAnimationFrame sample with fixed synthetic movement durations and visual inspection. Fewer than 20 frames is explicitly tagged too short for p95/p99 comparisons. Linux CPU and RSS are sampled from Chromium child processes: CPU is approximate and shared mappings can count multiple times in RSS. Network, GPU, different operating systems, and full mode acceptance need separate tests.
