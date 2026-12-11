# Wave 6 · O2-13: perception in solo Hunt

The Warden now investigates short-lived reports of audible door, panel, impact
and running cues. Occluded sounds need a currently open, connected path that
fits the sound's distance budget. The clue stores a place, not a player or a
live position. A clear visual reacquisition overrides an acoustic clue. After
three seconds without sight it checks an eligible heard location or searches
near its last visual contact for up to five seconds. Hidden movement and raw
distance to a concealed student do not steer it, and short-range pursuit
rechecks sight in that frame. User-facing launch and presentation are unchanged.

A bounded retry routes around a blocked first step when an alternative first
edge exists. This is not general path planning for arbitrary barricades.
Existing network Hunt uses the human Warden and is unchanged; no bot takeover
is implemented here. Tune cue audibility and real barricade navigation in a
separate school playtest before marking O2-13 complete.
