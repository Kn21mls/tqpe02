# Hunt: authority-verified thrown objects

The Warden's Listen ability can include recent impact positions from thrown
objects that the room itself advanced into the map or floor. The room
reports only the contact position and bounds the number, source range and
lifetime of cues. Slow settling or expiry without a physical contact is
not a cue, and no player identity or live player location is emitted.

This does not infer impacts for client-driven heavy furniture from movement
messages. Actual sound propagation and the two-browser throw-and-listen
experience are separate playtest gates.
