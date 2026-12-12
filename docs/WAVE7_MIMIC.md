# Wave 7: witnessed movement cues (O2-41)

The existing opt-in LAN Chaos lobby mimic can now replay a short walk, stationary crouch, or a left/right turn alongside the jump and catalog emotes. It is not a normal NPC, still checks the same 45-second quiet period, and spends only one room roll across all cue types. Use a matching preview LAN build with `NIS_PLAYTEST_MIMIC=1 npm run lan`; the feature is off by default.

The authority classifies fresh accepted pose samples, not raw inputs. A motion needs three or more consistent samples over at least 300 ms, a continuous common set of eligible witnesses during the sampled motion, and current floor support. Long gaps, mixed turn directions, hiding, disconnect and invalid poses interrupt the evidence. Crouch is a witnessed replicated posture, not proof of physical eye height. Source poses and sample path are never transmitted in the cue; the witness sees one action enum, fictional anchor/facing, derived appearance and expiry. A walk moves .42 m on the fictional path, shielded by floor, headroom, wall and passage checks. The stock rigs handle the visual motions. No mic data, copied trajectories, identifying labels, chat, or roster/collision actor.

Tests exercise the room protocol and replay lifecycle; two simultaneous rendered clients and subjective horror acceptance remain open. No changes to Hero or menu design.
