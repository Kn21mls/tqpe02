# RC07: clean, lighter Free Play rendering

This replaces the tape look described in the previous evening lighting note.
Game modes no longer apply a visual VHS setting. Single-player Hunt now uses
the same current map as Free Play.

- Ambient bounce and moderate exposure lift the corridor between sources; baked
  gradients, opaque materials, and local fixture cues remain. No camera-distance
  fog, scanlines, simulated signal loss, bloom, or screen-space contact pass.
- Adaptive, Low and Potato render directly with AgX. Since 23 December 2026 Medium
  resolves edges with the optional film finish and stays direct without it. High retains its
  MSAA resolve for edges, with no optional screen-space effects.
- On the digest-verified RC07 map, five existing transmissive meshes use simple
  tinted transparency below High in Free Play. The complete material set must
  match or the replacement is not used. Since 31 December 2026 High looks through
  the same panes: refraction cost a second drawing of the school, and the evening
  light darkened what was behind the glass twice. `?potatoGlass=original`
  isolates the cost without changing map geometry or controls.
- Existing progressive texture loading continues on supported devices. This
  release targets per-frame work separately; loading time is not FPS.

## Controlled comparison

Identical RC07 geometry, Medium at 800×450, same camera and software WebGL
Chromium/SwiftShader. After three warmup draws, the median of six draws per view,
including a pixel read to wait for rendering:

| View | Previous ms | Clean ms |
| --- | ---: | ---: |
| Gallery | 631.9 | 558.9 |
| Lounge | 726.6 | 528.7 |
| Lockers | 989.5 | 793.2 |
| Landing | 471.0 | 441.2 |

No WebGL errors. These are software frame-work comparisons, not gameplay FPS
on physical school laptops. Stock Chromium also reached play via the original
`/index.html#hunt` link and loaded RC07 through the progressive route on Low.
