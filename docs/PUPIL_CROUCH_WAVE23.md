# Wave 23 · Crouch and grip gait

The production pupil `characters/student-v2.glb` (unchanged) retains its mesh,
skin, supplied animations and rig. The original crouch puts its negative
`up` keys onto forward Z in the exported hips position track, not vertical Y.
At crouch idle, hips were still about .95 m up and both shoes at least .289 m
above the floor. The original walking-crouch knee pattern also left both feet
in the air: its lowest sole over an entire cycle was 0.3093 m high.

For the measured v2 rig, a one-time clip preparation solves the two leg links
against authored flat-floor support tracks. Stance covers 62.5% of each cyclic
step, returning the swing foot smoothly with about 10 cm clearance and
shifting the hips towards the support foot. The body stays about 0.62 m at the
pelvis, and the authored torso and arm rotation tracks remain. The same
corrected clips feed the first-person masked body and the full remote pupil.
Grab/release reuses the corresponding lower-body clock instead of resetting
the gait. The fallback for an unrecognized rig is the original animation.
The player/camera/network anchors and authoritative collision are unchanged.
There are no extra frame-loop raycasts or iterative IK solves.

`node --test test/student-crouch.test.js`: decoded production skin, 240 samples
per clip including between keys. Worst absolute planted sole height error
0.02 mm idle, 0.19 mm moving; max flat-floor slip 0.06 mm during the sampled
support at the nominal 1.35 m/s. This tests geometry, not physical FPS or
visual acceptance on actual hardware. The same fixture checks local/remote
floor anchors, grip/release pose continuity and the first-person near plane
through the standing/crouched blend. The deck video is a same-rig,
same-camera render stand, not a physical gameplay recording.

Remaining animation scope: no adaptation of each foot to individual stair
treads, no turn-in-place step, no new run or jump/landing clip. For future
assets, export root-relative Y-up pelvis translations and in-place contact
cycles, with named matching ankle and knee joints and sole/toe reference
points. Add foot contact intervals for walk/run/crouch, step-up/down and
different-radius turns, including loop endpoints and lowest/clearance marks.
Add push/pull posture and empty/light/heavy hand variants as separate arm/
torso tracks; provide explicit grip anchors and optional hip/chest twist,
without changing joint IDs or skin influence layouts without validation.
