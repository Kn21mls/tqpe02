# Godot Web startup failure recovery

The Web post-export adapter only bounds the stock `index.wasm` and
`index.pck` downloads. It rejects malformed WebAssembly headers before
calling the browser compiler and checks the decoded body length when the
export supplies a size. Complete response bytes still stream unchanged.
This is a loading sanity check; world-pack SHA verification and mounting
remain separate.

Timeouts are 25 seconds without bytes (including waiting for headers) and
180 seconds overall per response. A timeout aborts the current response and
shows the existing Retry button rather than silently waiting through four
new requests. Fast failures still use Godot's bounded retries. No global
fetch override, map/Worker changes, or effect on standalone/native loading.

## Browser reproduction

Stage a new web export; run the ordinary `tools/godot-loader.mjs` post-build
step in its isolated site root first. Use a Playwright Chromium installation
or set `CHROMIUM_EXECUTABLE` to a known Chromium binary.

```sh
NIS_WEB_SOFTWARE=1 NIS_PLAY=1 node tools/check-godot-startup-browser.mjs PATH/TO/WEB_EXPORT bad-wasm
NIS_WEB_SOFTWARE=1 NIS_SKIP_RECOVERY=1 node tools/check-godot-startup-browser.mjs PATH/TO/WEB_EXPORT stalled-wasm
```

The test serves the supplied files on loopback only. The crashed resource is
synthetic: the first run gets an invalid WASM body, then the actual Retry
button reloads with healthy files. The stall fixture checks that the browser
closes the ongoing body instead of launching another timed-out request.
`healthy` runs the same script with no injected error.

### Receipt: source #220 at `6db1fc5d`

Chromium 143/SwiftShader, 640×360, local HTTP. The exact menu PCK
(`ab28b05b…`), engine WASM (`ff9a6dd1…`), and both role PCKs stayed the same.

- Malformed WASM: visible Retry after 3.282 s. The actual button reloaded
  and reached the Godot menu in 3.966 s; normal Free Play became controllable
  after 26.581 s, with native pointer lock and visible movement under W.
- Stalled WASM: Retry after 25.250 s. One WASM request, socket closed,
  no unhandled page errors. The preloader did not start a new download.
- Healthy startup sample: old loader 2.439 s, guard 3.531 s to menu.
  The old run logged one aborted PCK request. Both reached the real menu;
  this single pair is not enough to establish startup cost, speed gains,
  or timing parity. No Safari, physical-phone, or production verification.

The spinner's existing fallback still applies to long engine initialization
outside a download. This adapter does not shrink files or change FPS.
