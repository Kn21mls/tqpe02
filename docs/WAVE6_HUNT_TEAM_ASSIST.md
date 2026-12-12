# Wave 6 · O2-12: consistent team lid assistance

When a student starts opening a repair lid, a second ready, living,
unconcealed classmate within visible reach counts as assistance. The authority
fixes the duration for this attempt (one second with assistance, two without).
It reports this to the opener only. Walking away after helping start the lid
does not make an almost complete action fail, and a hidden or fallen
classmate cannot give assistance or reveal their location through it.
The existing in-game prompt consumes the optional personal `lidHold` field;
old room servers retain the previous prediction behavior. Hero and menu are
unchanged. Worker/LAN share the same logic and no external services are used.

This is the consistency slice, not yet a shared repair handoff or separate
player objectives. Cooperative browser gameplay still needs acceptance.
