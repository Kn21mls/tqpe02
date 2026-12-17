# Godot Web: isolated room service rollout

This document does not authorize a deployment. Default production and preview
builds keep the existing Three.js room service and do not contact a Worker to
verify this opt-in. Godot Solo and LAN do not depend on it.

## Before opt-in

1. Keep the production checkpoint for both domains (Vercel deployment and
   commit plus the active **classic** Cloudflare Worker version). Preserve
   existing private rooms, meanings of `/?room=<code>`, and the classic
   `socketURL`. Do not run the classic publish workflow as a shortcut for
   this rollout.
2. In the Godot source branch, use `internet/wrangler.godot.toml` for the
   **separate** `nis-files-rooms-rc07` service and its independent Durable
   Objects. Check the current manifest/pin, rebuild and verify the collision
   package, then run the two-local-Worker isolation probe
   `node internet/probe-godot-stage.mjs` with two separate persist paths.
   The repository's token scoped to `nis-files-rooms` is not evidence of
   authority over the second Worker. A release operator with separate scoped
   authorization must verify the target, plan, limits and credentials
   without sharing a secret. Do not copy or migrate the existing room DB.
3. Only after a separately approved deployment of the new service, verify
   its own deployment/version and rollback history (or, for a first
   deployment, the site-off rollback below). Check the real HTTPS
   `/rooms?capabilities=1` from both public origins: HTTP 200, matching CORS,
   `operators:1`, and one current map hash matching the Godot client's
   admission pin; the original Worker must still accept classic invitations.
   The build check is read-only and does not create any rooms.
4. In approved test rooms with synthetic players, run two rendered clients across several
   match modes including Operators; test start, late/invalid code, private
   listing, reconnect/rematch, one old invite, and memory under simultaneous
   matches. Local/headless tests, HTTP capability and empty public lists
   cannot establish those conditions. Do not widen production CORS to test
   a random preview host.

## Switch and rollback

Set `NIS_GODOT_PUBLIC_ROOMS=1` for **Production only** and build from the
verified release (enable Vercel’s system environment variables so the
build sees `VERCEL_ENV=production`).
`tools/godot-room-config.mjs` fails the opted-in build unless the isolated
endpoint proves both origins and the exact current-map capabilities. It
adds only `godotSocketURL` to the deployed `/room-service.json`; the checked-in
service remains unchanged. Verify the actual served config and that old
links and both public origins still use their intended paths.

If rollback is necessary, remove that setting and rebuild, or promote the
saved site deployment without `godotSocketURL`. Check both domains truly
serve the former config and that the classic invite still works. Stop
opening new Godot rooms but leave the separate Worker/database available
for already connected clients and their in-memory reconnects; do not
delete namespaces or assume an empty public list means no private rooms.
Treat future Worker code rollback as a separate decision; it does not undo
stored data. No classic Worker change is needed for site-off rollback.

At implementation the separate endpoint returned 404; this patch does not
make the production Godot lobby playable before the launch gates above.
