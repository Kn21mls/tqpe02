# Wave 14: why the authored 24 kg desk does not move

Baseline: the #132 tree at `d033bd658147cf832709b6fc98438cfc3d238d8a`,
map geometry SHA-256 `d61c2ff1fe8ce791fad3e165a74e39bf0a0a3c1cb1df8f81c4e3c0f63e8d0e66`.
The earlier #129 results already established normal two-client input,
accepted distinct grips, no effective translation, and observed owner transfer.
This follow-up is offline Rapier isolation, not a new rendered LAN pass.

## Controlled results

Grab `desk_laminate_001#zerjeq`, unchanged real footprint and convex compound
(actual simulated mass 24.00056 kg), from the audited clear stance at
`(114.480205, 3.609863, 63.732100)`; standing eye 1.62 m above that.
Camera yaw/pitch `(-1.383978, -0.543280)`, real catalogue ray, floor-level
ordinary lateral grip intent. Each fixed 1/60 s tick requests step
`(0.00279, -0.00855)` in X/Z, after the existing player-versus-furniture
sweep. No extra impulse, force limit, friction tune or elevated pose.

| Diagnostic support only | Maximum X/Z desk travel |
| --- | ---: |
| First original authored map repeat, 64 ticks | 0.01349 m |
| Single synthetic flat support, default friction | 0.54086 m |
| Two almost coplanar synthetic flat supports, same friction | 0.54090 m |
| Flat box control with increased material friction (.94) | 0.53064 m |
| Flat two-triangle control with increased material friction (.94) | 0.53030 m |
| Final paired original map control; grip released at tick 11 | 0.00619 m |
| Same map, excluding only one identified 12-triangle component from the *private test collision* | 0.54094 m |

The alternate native runs differ in first-step contact timing, but both fail
to make material progress. Neither nominal mass, high floor friction, using
a triangle collider, nor two ordinary flat support layers alone explains
the observed failure. The last comparison leaves the authored floor,
furniture compound and every other authored fixture unchanged.

## Specific authored ownership conflict

The tested moving compound contains the desktop and owns a thin
`steel_black` component from `mesh_30_8`, bounds
`[115.7578125, 4.35986328125, 63.2109375]` to
`[115.9453125, 4.373046875, 63.328125]`.
A separate 12-triangle component in that same mesh starts **exactly** at the
top of the base; its bounds are
`[115.828125, 4.373046875, 63.2578125]` to
`[115.875, 4.4521484375, 63.28125]`. It has no movable owner. Two first-tick
lateral contacts against this static source showed penetration depths
approximately 0.0703 m and 0.1172 m. Removing just these 12 triangles from
the private tester's static set restores motion; no production geometry was
removed. The native floor contacts included `floor_f2` and `room_class`.

This supports an authored ownership conflict, not a movement or transport
failure. It does not identify the creator's intended accessory ownership.
Before fixing, confirm whether the stem and any attached object should move
with the desk, or whether the workstation should remain immovable. Do not
hide a real collider, broaden automatic hardware attachment across the map,
or adjust global force/friction. Any eventual ownership change must preserve
or migrate item identity, map contract, and client/authority parity, then pass
the original two-render grab/move/handoff scenario. O2-21 (#32) remains open.

## Reproduction and export acceptance

Run `node tools/check-authored-desk-ownership.mjs` from an installed checkout.
It verifies the original GLB hash, both 12-triangle components, their world
bounds and the one-sided catalogue ownership without touching collision.
`node tools/check-pushpull-glb.mjs` is the existing separate real-map motion
control; it does not accept the affected desk. For instrumented reproduction
of the motion failure, start from the standing pose and fixed step above and
log desk position, collider parent, contacts and the accepted grip after each
step. Retain the native collision in the gameplay test.

- **Movable workstation:** the map author should explicitly assign the base,
  stem, and any attached screen/cabling to the same stable prop root. Provide
  a named, floor-aligned pivot at the current desk reference position and
  preserve the full geometry; the static export must not leave a duplicate
  collider for any owned moving component. Validate that the prop identity
  and pivot survive the export, or migrate them deliberately. Regenerate and
  compare browser/LAN and packed Worker catalogue and collision for the same
  map hash before integration.
- **Fixed workstation:** if any part is intentionally a fixed obstacle,
  export the complete assembly as fixed. Do not test its traversal or make
  the stem disappear. Choose a separate authored movable object and a
  measured, legitimately fitting opening for the LAN fixture.
- **Traversal:** first verify two clients catch the naturally placed prop
  from separate clear stances with normal input. Move at least 0.16 m while
  keeping ground contact and compare the pose on both screens. Test collision
  with the closed leaf, then open the door before approaching in a separate
  pass; the trailing edge must fully clear the open leaf. Finish with a
  voluntary release and a second run where the driver disconnects, confirming
  a stable handoff without losing the helper's contact or moving through a
  player. Keep physical-device and public-network acceptance separate.

## Wave 19: client and packed-authority coverage at the workstation

The shipped GLB still has the same hash as above. The locally packed Worker
fixture verified against `internet/assets/pin.json` (map version
`6dc2485afc94…`, uncompressed SHA-256 `3a31a9c78ecf…`). The source comparison
uses the LAN/full-map ray path, not a new rendered doorway run:

| Full-map ray (direction −Z, maximum 0.19 m) | No prop filter | Ignore only `desk_laminate_001#zerjeq` |
| --- | --- | --- |
| Stem: `[115.85, 4.41, 63.325]` | 0.043750 m hit | same stem hit |
| Base: `[115.85, 4.365, 63.4]` | 0.071875 m hit | no hit |

The packed fixture has no hit on either ray, with or without the exact
desk filter. This is not a different stem ownership verdict: the current
packed arena is cropped to the navigation bounds plus padding, with
maximum X = 97.867996 m. That workstation is at X ≈ 115.85 m. The absence
of a packed hit is not proof the stem is clear, or that the outdoor/full-map
client should ignore it. If a later public arena includes this room, require
the same owner-filter diagnostics inside the new packed coverage. The live
public Worker was not accessed or changed.

**Next Blender handoff:** point the map author to
`mesh_30_8 / steel_black`, desk `desk_laminate_001#zerjeq`, and the exact two
bounding boxes above. Ask for an explicit choice: either the base *and*
touching stem/accessory move together in one rigid authored assembly, or
the whole workstation is fixed. For a movable assembly, preserve its stable
root/pivot and full geometry, and verify the exported item ID and static-vs-
movable triangle ownership before any LAN or packed playtest. Do not simply
remove the stem or widen automatic attachment heuristics.
