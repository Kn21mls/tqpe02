# Wave 8 · shared acceptance candidate

This branch starts from the checked [#108 stability checkpoint](https://github.com/Kn21mls/tqpe02/pull/108)
(`1283db0`), not a merge of the entire Wave 6/7 experimental branches.
No changes to Hero, main menu, art, authored map, main, production or the
public Worker were made for this check. The full Wave 6 preview stays at
`370c88b` and older checkpoints stay in place.

## Run one matching game

From this branch on macOS, open `Start Wi-Fi.command` to build and start a
private Wi-Fi room. For the validated Push & Pull path use `?grip2=1#play`
in both browsers, choose Chaos and pass the invite to the other client.
Use the same branch for every room participant. The hosted frontend
Preview is not a substitute for the matching LAN/Worker.

The authored 40 kg sofa (`leather_red#s0jka1`) is the shared test object.
Using two separate rendered Chromium contexts with emulated touch, both
contacts were accepted, backward input moved the observed prop ~22 cm
without detectable lift, and handing off kept the other contact and the
accepted server transform. The new reach fix skips the moving object's own
exact baked faces only. Rays through an actual locker and a separate sofa
behind the contact are still blocked. The held surface grip has two
measured wrist targets. Phone hardware, subjective feel and unrestricted
doorway traversal have not been certified. Do not fit a ~0.925 m-wide
horizontal projection through an opening that is narrower; getting blocked
there is expected, not a reason to disable collision.

## Client/Worker compatibility, checked against running services

| Service | Tested on this checkout | Reported capability |
|---|---|---|
| LAN and local Worker | Map-pinned two-socket actual furniture probe; four directions, coast, handoff | Grip 2.0 |
| Local Worker | Basic Hunt/Seek/Chaos rooms and an active private Chaos round with modern and legacy clients | Modern: Grip 2.0, shove, acknowledged recovery. Legacy: grip/shove not offered. |
| Existing public Worker | Two production origins entered the same temporary private Chaos room and both reached active play; repeated after the spawn grace with accepted grounded poses | Modern received no Grip 2.0, shove or acknowledged recovery. No modern carry path was exercised. Public frontend advertises Hunt, Chaos and Seek only. |

To reproduce the diagnostics run `node tools/check-room-capabilities.mjs`
against the matching local Worker on ports 4691/4692. `--public` explicitly
limits the smoke to the existing NIS public host and private ephemeral
rooms. It does not publish, reconfigure or restart anything. Production's
HTTP or successful socket handshake alone does not establish support.

## Chaos: accepted joint build

With two matching LAN clients, start Chaos and play the rematches to see
classic panels, the separate team relay and the team crate delivery. Two
rendered clients on the school verified normal E scoring, physical mouse
pickup/drop, sent and observed crate movement, one point, return to source,
and the results button. The scenario staged real accepted positions and
skipped only the timer wait; not an uninterrupted human walk or a phone test.
Legacy clients fall back to panel rounds instead of receiving delivery crates.

## Ally carry: accepted posture slice

On the Wave 8 #120 tree two rendered game clients and one protocol-only
opponent exercised normal G offer, Y consent, S move and cancellation with
N. The supported target stayed put before consent, then followed the
accepted ~0.345 m movement; the carrier entered and left the visible
carrying stance, and the client reported no uncaught JS error. The fixture
staged only initial positions. This proves the posture and synchronized
drop, not three renders, hardware acceptance or a new passenger rig.

## Remaining candidates

Keep unfinished work in source drafts: Hunt objectives/handoff
[#107](https://github.com/Kn21mls/tqpe02/pull/107) / [#111](https://github.com/Kn21mls/tqpe02/pull/111)
and safer last-seen search [#117](https://github.com/Kn21mls/tqpe02/pull/117);
Operators school mode [#114](https://github.com/Kn21mls/tqpe02/pull/114)
and door replay / local restart [#119](https://github.com/Kn21mls/tqpe02/pull/119);
Seek privacy [#115](https://github.com/Kn21mls/tqpe02/pull/115);
local XP [#110](https://github.com/Kn21mls/tqpe02/pull/110), experimental
LAN receipts [#118](https://github.com/Kn21mls/tqpe02/pull/118) and
optional mimic [#109](https://github.com/Kn21mls/tqpe02/pull/109).

Unit tests, real WebSocket clients, rendered Chromium with emulated input,
physical devices and a human playtest are distinct. Don't mark unverified
drafts as accepted or deploy production from this documentation.
