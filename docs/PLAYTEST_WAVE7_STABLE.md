# NIS Files Wave 7: stable playtest checkpoint

This branch is a conservative integration candidate, not a production deployment.
Its base is the currently published Wave 4 revision `fd955128`. It takes
the Wave 5 fixes and rules (#93), the Wave 6 visual fall/recovery reconciliation
(#100), and the deterministic regression fix for a carried player's recovery
location (#105). The joint two-rendered-client fall/recovery proof belongs to
#93 + #100; #105 preserves the server-approved pose and has focused Rapier tests.
The full Wave 6 preview is preserved separately at `370c88b` (#106).

| Kept here | Left for gated playtesting |
|---|---|
| Fair Seek role rotation, safe local/remote fall recovery, basketball timer, corridor light obstruction check. | Grip 2.0, Operators, optional new mimic, obstacle route, Wave 6 Hunt/Chaos/Seek experiments. |

Quality gates for this branch: full Node suite, map/hash, build/dist, local
Worker and LAN smoke checks. Before any release, check the actual public Worker
with the matching client. CI confirming the local Worker does not deploy the
public Worker. The previous public release job skipped the real Worker upload;
HTTP availability alone does not establish compatible round capabilities.
Do not merge the experimental aggregate or change Hero/menu from this branch.

Run `Start Wi-Fi.command` on macOS from this branch and join its LAN room
from a second client. In Chaos verify X fall → rise on both clients; in Seek
verify role rotation after rematch. Regressions and experimental test steps
belong in their source PRs, not in a production merge. Quick rollback is a
return to the current `main@fd955128`; the pre-Wave 4 checkpoint is untouched.
