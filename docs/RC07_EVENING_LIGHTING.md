# RC07 evening-lighting validation

Scope: the existing RC07 solo renderer only. Keep map geometry, objects, base material textures,
physics, audio, first-person controls, production menu/atrium, and multiplayer
unchanged. The aesthetic target is an empty school after classes: bright
neutral-white ceiling panels, readable shadow detail, subtly warm bounce,
and soft reflections sourced from the existing fixtures. No global coloured
light, vignette, or VHS compensating for the scene.

## Source
- Baseline production revision: `b641237` (PR #198), exact RC07 GLB content
  SHA-256 `dd9b24c8d628e0aac8775b1f3d6ed13881e957d46869c39babedc2abccd8f5da`.
- The existing per-floor lightmaps and separate RC07 analytic field were
  verified against the production manifests. The RC07 panel atlas alone
  was regenerated from the current game GLB with the offline CPU utility
  `node tools/encode-rc07-panels.mjs --check`. The menu and legacy atlas are
  unchanged. Existing circuit membership and the six atlas layers are kept.
  The repository's Blender source is not established as the source of this
  RC07 map. This pass does not claim a new Blender/Cycles bake.
- Read-only analytic-field reproduction verified identical decoded RGBA.
  The deflate container differs across runtime versions; a raw compressed
  file mismatch alone is not evidence that lighting data changed.
- The older in-browser lighting lab targets a different map digest; do not
  use its screenshots as evidence of the RC07 renderer.
- The named photographic reference was absent from the supplied brief
  attachment. It was requested separately; do not claim a calibration
  against that image before inspection.

## Development evidence

- Six clean baseline frames were produced by the actual browser renderer,
  including its output pass, not by direct scene rendering or image generation.
- V1 comparison at identical pose: lounge ceiling sampled median 134 → 91
  and panel 231 → 235 in display-referred luma [0–255]. These are measurements
  of matched browser patches, not measurements of the missing reference.
- Regenerated fixture atlas added 16.2 KiB. Across the in-bounds triangle
  centroids weighted by surface area, the original versus regenerated
  coverage within one texel is 87.4% versus 100%. Coverage is a source
  alignment check, not a claim that every reflected ray is correct.
- Geometry/physics hotfix PR #199 is independent from this branch's lighting
  setup and remains a prerequisite when deploying the current main.

- V2 Medium fresh-context loopback comparison, 1120 × 630, software
  Chromium (ANGLE SwiftShader), identical settings: 8.721 s to solo readiness
  before and 9.063 s after, 26.440 MB and 26.461 MB transferred, 1.43 GiB and
  1.45 GiB peak summed browser-process RSS through load. These are individual
  runs, not target-network or GPU gameplay benchmarks. No WebGL loss or page
  errors in either run.
- Independent visual review confirmed more localized fixture contrast and
  readable surfaces. It identified excessive transom black levels and hard
  pane streaks in V2; those are local material/output issues, not a reason to
  change global exposure.
- V2 Vercel deployment from draft PR #200 is a protected preview. The separate
  stair-access hotfix #199 is on production; the evening light is not.

## Gates
1. Compare actual WebGL output at identical camera, FOV, settings, and engine,
   with VHS disabled in the main comparison. Label any app/web engine fallback
   and isolate captures from production builds.
2. Check the reference corridor first; assess other spaces separately. Check
   ceiling texture between panels, legibility of doorways and textured
   surfaces, glass and floor reflections, hard seams, and unintended spill.
3. Confirm room switches/flicker, preview menu identity, both standard and
   streamed solo entry, and weak-quality settings.
4. Report measured, not target, cold/repeat ready-time, frame pacing, and
   memory. Distinguish local software-rendered Chromium, desktop Chrome and
   WebKit from physical Safari results. No production merge without the checks
   and independent review.

## Revised acceptance: match the existing menu and Look Around

The later direction uses the existing Living School entrance scenes and
their Look Around tape effect rather than the missing photo. The production
landing itself is a separate renderer and is not edited. The effects-off
comparison remains useful as a check that light is not coming from the tape
filter.

- In a matched Chromium Medium locker shot, the clarity pass left camera,
  triangle/draw counts and overall exposure unchanged. An independent edge
  fit on two diagonal frame segments improved from .289/.283 to .150/.133
  px RMS. This is edge smoothing, not replacement HD source textures.
- The initial 800×450 Low pair, fresh contexts on local software Chromium,
  reached ready at 7.403 s and 26.463 MB with the original loader versus
  6.369 s and 23.970 MB with the verified texture stream. No repeated cases
  or physical GPU FPS are claimed. A subsequent default-path Low smoke on
  the integrated loading changes reached ready at 5.785 s and 23.973 MB.
- The streamed core still contains the full geometry and collision receivers.
  Only higher texture levels are optional. Medium/High previews request
  at most one nearby upgrade at a time after responsive frames; weak presets
  preserve their initial nearby textures without extra background requests.
  The weak desktop Chromium automatic path can retry the complete hashed
  asset before scene publication; manual map-stream verification is strict.
  `?mapStream=0` opts out.
- Hardware frame pacing and Safari remain unverified. Linux WebKit's
  packaged engine was unavailable because its host ICU library was missing.
