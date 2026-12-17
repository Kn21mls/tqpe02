# Godot Web: existing Worker rollout

Publish only after explicit approval and successful checkpoints below. The
target is **the existing** `nis-files-rooms`, not `nis-files-rooms-rc07`.
Do not create a Worker or change `room-service.json`. The published Godot client
already probes the existing address and refuses an unsupported arena. The
Worker configuration selects either the existing profiles or Godot-only with
the exact current map pin; no new map geometry, endpoint, paid dependency,
Durable Object class or migration is introduced. Current-map authority keys
include the map pin; legacy keys and directory records are kept.

**Expected tradeoff:** during Godot-only, new Godot matches use the current
school. Old legacy-map invitations are refused with a version error, not
silently redirected or deleted. Do not switch profiles during an active match.
A blank public list cannot establish that private games are inactive.

## Gates (stop if any are missing)

1. Record the exact intended candidate commit, both production site aliases'
   active Vercel deployment, the Cloudflare account, and the active deployment
   and rollback version of **nis-files-rooms**. Verify that the rollback
   version is still available, traffic is not split, and the existing GAME and
   DIRECTORY bindings and migration tags match the recorded deployment history.
   Check the Workers plan and known active sessions in the owning account.
2. Test the reviewed commit: build / check map and verified collision assets;
   verify same-storage profile switch + rollback with
   `node internet/probe-godot-existing.mjs` (local only); then pass the two-client
   rendered objective cases before release, including Operators, reconnect and
   rematch. Local capabilities or an empty lobby are not equivalent to
   gameplay/hosted resource acceptance. For the Free plan the SQLite classes
   are supported; check actual CPU, memory and quotas in the owning account.
3. Verify read access to the exact existing Worker and its live deployment via
   the owner's dashboard or scoped API credentials. Cloudflare **Individual
   Workers → Editor → nis-files-rooms** is the appropriate deployment scope
   for this *existing* Worker, if the grant is active. Do not create, replace,
   print, move or broaden the existing GitHub secret. Old workflow revisions
   only publish the classic profile. Do not run an old workflow as a shortcut.

## Owner-authorized publication

When the exact verified Web and server release is on `main` and Vercel
serves it, use workflow **Verify NIS Files** with `publish_worker=true`,
`worker_profile=godot-existing`, and the full approved active
`expected_worker_version` UUID. The workflow keeps the classic default,
confirms exact Godot HTML/JS/PCK on both sites, and takes a read-only
checkpoint from the existing Cloudflare script using the existing repository
secret. A missing credential, stale version or split traffic stops release.
The post-deploy step only checks production capabilities; run the authorized
two-player smoke separately. Never print or copy the token.

For manual publication, in a clean checkout of the exact approved **server** SHA (includes
`internet/wrangler.godot-existing.toml`), the release operator can run:

```sh
npm ci --no-audit --no-fund
npm run build:arena -- --rc07
git diff --exit-code -- internet/assets/pin-rc07.json
npx --yes wrangler@4.170.0 deployments list --config internet/wrangler.godot-existing.toml
```

Verify the authenticated account owns the existing
`nis-files-rooms.nis-files-game.workers.dev` deployment and the printed
active ID agrees with Gate 1. If missing, wrong account, or unauthorized:
**stop**, do not let deployment bootstrap a resource. Only after the separate
go-ahead, use that account's verified existing-Worker credential and run:

```sh
npx --yes wrangler@4.170.0 deploy --config internet/wrangler.godot-existing.toml
```

Verify `/rooms?capabilities=1` on the same Worker from both site origins:
HTTP 200, exact CORS, `operators:1`, and `mapVersion` and the only entry in
`mapVersions` equal the current Godot pin. Then test two real clients in
authorized synthetic rooms and verify runtime resource budget. No Vercel
redeployment or config change is required to switch the Worker profile if the
already deployed client passes acceptance. Optional CI verification:
`NIS_GODOT_PUBLIC_ROOMS=1` on Production only makes builds require these
capabilities on both origins; it **never changes routing or turns on rooms**.

## Rollback

Do not create new rooms if results regress. Restore the recorded prior
Worker version on the same account and script in **Deployments**; verify
active traffic and both site origins, then verify a classic link. Switch off
the optional Vercel build readiness check if it was set. Reverting the site
alone does not roll back the Worker. No deletion, migration or copy of
the database and no assumption that old/new in-flight matches survive a
code/profile switch. Keep version IDs and rollout timing, not room
tickets, in the release record.
