# O2-19: first local progression slice

Preview with `/?localProgress=1&obstacle=1#play`. In solo Free Play the game readout now shows XP and a level explicitly scoped to this device. First completed physical paper-plane flight of at least 1 m, first valid basketball basket and upright Bottle Flip grant 10 XP each, a two-return wall tennis rally and completed obstacle course 15 each. Levels are computed from 30-XP steps. There is no repeat grinding, award from restored old high scores, participation-only reward, or other source of XP.

Each achievement is one fixed localStorage key storing only its timestamp. XP, level and the display label are derived from the built-in catalogue, not editable aggregate totals. With storage disabled the awards remain session-only. This is convenience persistence, not an authenticated ledger: never sync or trust this profile as online evidence. LAN, public multiplayer, ranked stats, cosmetics, levels outside this preview and cross-device accounts are not implemented here.

Presentation contract: the gameplay's read-only `nis:localProgress` event emits an initial/current {scope, xp, level, achievements} snapshot or null on leave; triggering an event cannot grant XP. There is no design dependency or change to Hero, main menu, initial screen or server schema. Localised label adapters are for in-game feedback only.

## Earned titles

The presentation event includes `titles` and `featuredTitle` under the same device-only scope. Paper pilot, Route runner, Trick shot and All-rounder unlock from distinct sets of activity receipts. The more selective tier wins the in-game preview label automatically; nothing exposes it as an online identity and no title or XP total is persisted independently. An older presentation can safely ignore these additive fields.

A slow renderer no longer ends an active plane purely at the 6.5-second wall deadline before the solver has advanced at least 1.25 seconds. The existing real loss-of-speed, simulated lifetime and stop rules still short-circuit the flight. An absolute 20-second safety cap and interrupted events still clean up but cannot grant an achievement. The one-metre threshold and gameplay scoring source do not change.
