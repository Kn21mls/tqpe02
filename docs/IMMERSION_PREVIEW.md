# NIS Files · Immersion preview

This branch changes the in-game presentation, not the school geometry, baked assets, routes, Living School menu, network authority, or match rules. The production baseline immediately before this preview was `9eed7947300b06a1a3b86c0b6bd365cac60286f4`, already including the new student model.

## Intent and controls

Follow NIS DIRECTOR v1.0 and Liminality Core: the running school's ordinary fixtures, materials, and silence are the point. Do not manufacture tension through game-wide darkness or a forced filter. The revised Free Play suppresses automatic local horror appearances and blackout cues. The previous isolated director and network mode behavior are not repurposed.

**Sound and comfort** adds a 0–100 camera presentation intensity (default 65). Turning camera motion off or using reduced motion is still supported. Decorative movement does not drive aim, network pose, collision, or input. **Tape texture in Free Play** is Off by default. Subtle grain is an optional CSS overlay only in Solo Free Play; it does not change render scale, texture resolution, or trigger a WebGL pass. It stays off on Potato and when reducing motion. Phone/recordings keep their separate presentation.

## Review and rollback

Compare the same scene and quality in both builds, with tape off first. Inspect an ordinary play session, not just a diagnostic still. Use normal input to look at lit surfaces, enter and leave a locker, try the existing light switch and return to the menu. Verify audio using actual captures; label browser emulation and software GPU results explicitly. Keep real school photos, plans, Blender files and private references out of this repository.

Run `npm run check:map`, `node --test test/*.test.js`, `npm run build`, `npm run check:dist` and local legacy/RC07 LAN smokes. Keep preview and production separate. To revert locally, switch to the baseline commit or revert the preview commits; no migration, Worker rollout or asset replacement is required.
