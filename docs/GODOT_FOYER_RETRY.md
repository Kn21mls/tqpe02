# Godot Web: Retry stays available

Both startup assets can download at once. Failure of one rejects the
engine start; bytes from the other can still arrive. The foyer keeps
**Retry** and the previous-version entry visible after a confirmed
failure, even if such late progress arrives. A temporary watchdog
warning can still recover when bytes resume. A genuinely ready menu
still takes focus and removes the foyer.

The Russian and English feedback distinguishes an incomplete/damaged
file, a stalled download, an unavailable response, and a failed engine
start. The screen does not render exception messages or internal URLs.
No map, renderer settings, room connection, or Worker behavior changes.

## Reproduction on a staged export

Rebuild the foyer HTML and run the existing Godot Web post-export loader
step in the staged site root. Keep both old and new Web exports local:

```sh
NIS_WEB_SOFTWARE=1 node tools/check-godot-foyer-sticky-retry.mjs OLD_WEB_EXPORT NEW_WEB_EXPORT
```

The fixture uses ordinary Chromium navigation and a loopback server.
It corrupts the WASM response while the actual menu PCK keeps streaming,
then sends 1 MiB of additional valid bytes once Retry appears. Chromium's
network events verify that the browser received those later bytes.
The old foyer should hide Retry; the fixed one should keep the message
and action in both languages. Clicking Retry is then tested against
healthy files until the actual Godot menu is visible.

## Receipt: exact PR #220 `d56f2ec`

Chromium 143 / SwiftShader, 640×360, loopback HTTP. The compared exports
used the same menu PCK (`87259ba9…`), WASM (`ff9a6dd1…`), role packs,
poster and markup. Only the generated startup JS and inline foyer
script changed.

- Before: Retry appeared at 3.183 s, then disappeared when the menu's
  received body reached 1,114,112 bytes. The screen went back to
  the generic loading message even though the engine had failed.
- After: both RU and EN kept the malformed-file message and visible
  Retry when the same number of menu bytes arrived. Clicking Retry
  restored the actual main menu in 3.195 s (RU) / 2.799 s (EN).
  No unhandled page errors.

This verifies boot feedback and recovery, not public deployment,
startup speed, Safari, or the language of every in-game panel.
