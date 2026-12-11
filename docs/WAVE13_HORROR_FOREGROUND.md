# Horror Director: foreground observation gate

Wave 12's render entry could run one or more frames after the browser hid
the page, before the pause callback. Those frames could charge quiet time,
consume a rare Director opportunity, and advance the observer or lights.
The Solo observation now freezes on a hidden frame and resets its quiet
streak; regular pause clears that streak too. Free Play's other simulation
still follows its existing clock. The 8% roll, 45–90s active opportunity
window, cooldown, existing geometry, observer behavior, and 0.2s gaze rule
are unchanged. Network mimic rules and lobby scope are unchanged.

The regression separately checks hidden and resumed frames. It is a
foreground-clock contract, not a new horror cue or balance change.
