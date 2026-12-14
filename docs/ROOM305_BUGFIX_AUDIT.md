# Room 305 Solo: bugfix audit

Scope: the RC07 standalone preview and its browser entry point. The production
map manifest, multiplayer protocol and school floor plan are outside this change.

## Camera reference

- [Reissad's Bodycam description](https://www.reissad.com/bodycam), [official True Body clip](https://www.youtube.com/watch?v=yijRu-xuNQw), and the [developer's Steam footage](https://store.steampowered.com/app/2406770/Bodycam/).
- The useful visual traits are the slight alternating bank on foot contact,
  compression and recovery on steps, and brief weight transfer on turns and stops.
  This is a restrained original approximation, not a reconstruction of proprietary
  camera settings. The visual mount effect does not change the interaction ray,
  collision capsule, input sensitivity or networking.
- Verify walking, strafing, starts/stops, sharp turns, and a landing. Repeat with
  camera motion unchecked and with the OS reduced-motion setting enabled.

## Geometry, controls and rendering

- Keep the original 18,557,200-byte RC07 GLB and geometry pin. The published
  navigation and interaction descriptors were reproduced from that source; raw
  export baseline: six spawns, 117 door descriptors and 383 cover descriptors.
  This is structural evidence, not a room-by-room visual inspection.
- Play the actual standalone entry `/room-305/`; verify loading, settings,
  pause/resume, and exiting. A standalone launch should not use the online room service.
- Test the classroom light from inside, from out of range, and with an obstruction.
  Other rooms should keep their original lighting. Test both the action binding
  and the on-screen touch action.
- Check the classroom door from both sides, enter diagonally, close with the
  way clear, and try to close with the player in the swing path. Compare nearby
  doors with the small intentional set that start slightly ajar.
- Check the wall-mounted protractor assembly with the classroom lit. Test a camera
  change after standard map loading rather than changing the spawn: the Solo
  basketball fixture is generated around the initial spawn, not baked into Room 305.
- High render quality and better texture filtering are not new HD artwork.
  The restored eight finish textures are 168–560 px wide and up to 896 px high.
  Original higher-resolution materials, if available, need a separate asset pass.

## Audit record

- Visual sampling in the browser: both levels of the atrium, glass gallery,
  lounge, physics classroom, information centre, and the separate Room 305.
- Independent structural checks: finite positions/normals, valid indices,
  nonsingular transforms, byte-for-byte reproduction of navigation and
  interaction data. The compressed original contains zero-area facets,
  including in fine detail. This pass does not re-export or clean every facet.
- Regression gate: check the untouched lobby and the mobile layout/control
  suites as well as the Solo build. The existing Operators legacy-server
  assertion expected retired wording; the test now uses the current string
  without changing the multiplayer implementation.

### Candidate results

- Body-camera tests and Chromium render sampling confirmed contact-synced
  motion. Peak vertical dip was 1.4 cm walking and 1.9 cm running under the
  sampled cadence. OS reduced motion removed roll and dip without stopping
  movement. Severe hitches intentionally reseed the cosmetic effect.
- Door model audit: 89 moving leaves (86 closed, 3 ajar by 6–8°). All 178
  closed-door approach probes stopped and 168/178 open-door approach probes
  crossed. All 356 state/block/rebound scenarios passed. The remaining test
  failures are ten straight-line directions at six openings, involving static
  walls/rails and elevation changes; widening or rebuilding the plan was not done.
- The classroom board moved 40.3 cm as a rigid assembly. The repair added 64
  braces to 32 unsupported boards, fixed 153 auditorium seat supports and cleared
  three passages by repositioning proven obstructing props, not walls or floors.
- Light-switch geometry: 60/60 interior reach probes, 0/30 beyond reach or
  through the wall. The light uses the existing rockers and a room-local mask.
- Base and RC07 bundle/asset checks and the RC07 geometry pin passed, including
  the recovery path for interrupted asset transfers. Other settings and game
  modes retain existing browser code paths.
