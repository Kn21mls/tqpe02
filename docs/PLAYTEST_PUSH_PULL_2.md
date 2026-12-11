# Push & Pull 2.0: general playtest

Open the preview and use **Free Play** for the solo checks. The test uses furniture already on the real school map, not special props. Keep quality on **Potato** on slow devices. A prop wedged into authored geometry may be impossible to move; try another side or piece rather than calling a blocked prop a rendering fault.

1. Point at a reachable edge of a sofa or desk, hold LMB, and stand still. Watch the hands and furniture. Without stepping, the prop should not pull toward the camera; looking up should not lift it. The first-person head/hair should not enter the view.
2. Keep holding and take a step backward, then forward and sideways. Grab a corner, apply a sideways step, and look in the new direction: the contact should stay on the piece and the piece can turn. Compare a desk and a heavier sofa. When letting go, verify that the piece slows naturally rather than jumping or sticking to the player.
3. Approach a wall, then a clear doorway, then put furniture across a door's swing. Try to move the furniture into a wall and open a blocked door. Verify nothing clips through the obstacle; move the furniture aside and confirm the door works again. Listen for wood/hard-floor scrape and a distinct impact; a still prop should not scrape.
4. Pick up a light free-play item. Check normal hold/aim/charge/throw. Try opening the menu or falling while holding the heavy piece, and check the grip releases.
5. On a phone, hold the existing contextual interaction button, pull the left stick backward and steer with the right stick. Stop or release the contextual button; check that the correct pointer releases even if a thumb remains on another control.
6. In a private Chaos room hosted on trusted LAN, use two browsers and enter the preview with `?grip2=1` on both clients. Grab from different sides. Compare equal/opposing directions and then pull together. Check that leaving the room, releasing, and round transitions never leave a stuck grip, and the remaining player can keep moving (or reacquire if the held object became obstructed). Both clients should see the same piece and corresponding hands. Only repeat on public Internet after the Preview is confirmed to use a compatible authority; an old online Worker is not equivalent to LAN.

Report device/browser, build, step, object/location and observed behavior. A score from a headless run is not proof of on-device feel.

## Reproducible local browser checks

After `npm ci` and installing Chromium for Playwright, from the branch checkout run:

```sh
NIS_TEST_PUSH_PULL=1 npx playwright test test-pushpull2.spec.js --project=chromium --project=mobile-chrome --workers=1
```

The test stages the camera at a validated sofa on the unchanged school GLB using localhost-only review hooks. The grab, WASD, mouse-up, and two-finger touch controls are actual browser input after that initial placement. Mobile Chromium emulation does not certify a physical Android/iPhone or WebKit. The preview/manual route above also covers wall/door, multi-client visuals, audio feel, and hardware.
