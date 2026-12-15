# RC07: clean, lighter Free Play rendering

This replaces the game-side tape look described in the previous evening lighting
note. The menu and its Look Around mode keep their existing presentation. RC07's
game does not read the menu's tape setting or rewrite the old network client's
effects preference.

- Ambient bounce and moderate exposure lift the corridor between sources; baked
  gradients, opaque materials, and local fixture cues remain. No camera-distance
  fog, scanlines, simulated signal loss, bloom, or screen-space contact pass.
- Adaptive, Low, Medium and Potato render directly with AgX. High retains its
  MSAA resolve for edges, with no optional screen-space effects.
- On the digest-verified RC07 map, five existing transmissive meshes use simple
  tinted transparency below High in Free Play. The complete material set must
  match or the replacement is not used. Authored optics remain in High and in
  the other modes. `?potatoGlass=original` isolates the cost of the fallback
  without changing map geometry or controls.
- Existing progressive texture loading continues on supported devices. This
  release targets per-frame work separately; loading time is not FPS.
