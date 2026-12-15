# Production sync · 16 December 2026 (Uralsk)

The production baseline is `9eed7947300b06a1a3b86c0b6bd365cac60286f4`. It already includes the approved Student v3 and both current browser map profiles. Nothing in this cut changes either GLB, nav/collision pin, manifest or Worker authority; an upgrade to the public Worker is not a condition of this client release.

## Selected scope

- Ordinary game client: preserve authoritative signed door angles between snapshots, clear lingering locker reach pose, and let the RC07 Solo Hunt patrol open the actual obstructible route door.
- RC07 evening staircase light and F3 linoleum foot contacts from the reviewed Wave 5 slice; this is not a new map export.
- Psychological Horror V3 runtime for Free and Hunt: rare local presence and room-tone cues with settings, reversible panel interaction, bounded pursuit sound and capture that preserves the player's camera. Replay scoring, network privacy/rules, authoritative Hunt movement and timer rules are unchanged.

This PR does not merge Recovery Wave 6 or V3 wholesale, and does not close their outstanding acceptance gates. Experimental geometry streaming, alternative map/authoring exports, the W4 mode variants, unverified server changes and unrelated historical local prototypes are excluded. Do not use the older V3 draft to overwrite this production branch. Authored map and upstream private materials are never copied just because a local worktree contains them.

## Validation and rollback

Compare the exact release Git tree before and after merge. Use the existing CI build, Node tests, map/API gates and real runtime smoke. Verify that nisfiles.vercel.app serves that Git version's complete compatible fingerprint, then test ordinary gameplay; a Vercel Preview is not production or proof of network acceptance.

For rollback, restore the last known-good frontend deployment matching `9eed7947300b06a1a3b86c0b6bd365cac60286f4` or revert this release's merge commit with normal Git history and wait for the automatic Vercel build. Recheck the served bundle and public Worker compatibility. Do not regenerate or switch the map or Worker for a site-only rollback.
