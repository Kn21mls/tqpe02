# Wave 22 · pupil stance calibration

The previous shared model divided speed by 1.3 m/s for walk and 2.6 m/s for run. These are not the effective native sole speeds of the corrected v2 rig. Observe the **skinned shoe vertices** during the sole's near-floor, rearward movement, not the ankle joint or the entire loop. On each foot the packed asset points to 2.80 m/s for `walk` (1.000 s clip) and 6.66 m/s for `run` (0.667 s clip). Rate remains the actual speed divided by the measured native speed within bounded limits; grip-walk keeps the same timing because it reuses the walk sole tracks. Allow a slower minimum for gradual movement and furniture grips.

| Constant forward movement | Rate before → after | Planted shoe horizontal RMS slip, before → after |
| --- | --- | --- |
| Walk 2.4 m/s | 1.846 → 0.857 | 11.94 → 0.73 cm, both shoes |
| Run 4.3 m/s | 1.500 → 0.646 | 19.61 → 0.66 cm, both shoes |

`node --test test/student-gait.test.js` loads the shipped GLB and CPU samples 240 phases per loop. The floor plane is local Y=0; a stance sample has its sole in −4 to +2 cm, is at least 5 cm below the other sole and moves rearward in model space. The comparison adds the same constant forward player movement to each real deformed sole trajectory; only playback timing differs. The metric is **one flat-floor steady forward stance**, not a rendered capture, whole-stride score, or FPS result. This does not modify root motion, render masks, input, network snapshots, collision shapes, IK or audio.

The authored `crouch_walk` fails the stance criterion: sampled sole points remain at least 0.309 m above the bind-space floor in the clip. A cadence change cannot plant that foot. Crouch cadence remains unchanged; any correction needs verified authored anchoring instead of a global model offset. Reverse/strafe gait, ramps/stairs, acceleration/crossfades and held-object poses still need human acceptance.

**Combined client check:** On the MacBook perform a straight walk and run with a second rendered observer, then slow furniture grip and release. Review both shoes and step timing first on a level atrium line, then on doorway and stairs. Check animation transitions and audio separately, and report where feet visibly drift or clip. Compare the same route/movement at the same camera and runtime settings; do not substitute the test metric for the real review.
