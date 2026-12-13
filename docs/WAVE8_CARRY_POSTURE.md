# Wave 8 · O2-34: show accepted player carry

A consented carry now advertises an authority-only posture flag on the
already-visible carrier. The remote avatar preserves its authored carrying
arms while walking; the local first-person body uses the same authored
stance. Drop, cancellation and disconnect clear the posture. The fallen
partner's anchor, consent, physics, collision and movement rules are otherwise
unchanged. A furniture helper must let go before becoming a carrier.

The compact snapshot reader accepts this presentation bit only in server
snapshots. Client pose inputs cannot set it. Hidden players have no body flags.
Consent, partner identity and offer are not sent to bystanders in this bit.

This is a presentation slice, not a new shoulder rig or a claim of perfectly
aligned hands on the carried avatar. Validate LAN and real input separately
from the authority and shipped student-rig tests.

Post-Astra: the authority now sweeps every passenger body sample even on
normal short player updates. A blocked passenger drops at its last verified
anchor while the carrier can continue on their own clear path. This reuses
the current door and map collision state and does not change carry consent,
movement speed, snapshots, or fallback on older room servers.
