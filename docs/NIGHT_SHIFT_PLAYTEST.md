# NIS Files · Night Shift · playtest

This branch starts with Wave 23 existing-game polish and the designer's #159 menu as checked in #160. The additional menu changes are CSS only: the image is light enough to read school details with a separate local scrim under text, and long phone mode names wrap clear of their availability badge. Original structure, links, language, mode availability, input and imagery are retained.

The art target is a normal empty school after hours: bright ceiling panels, muted natural walls, readable door and locker fronts, dark windows and restrained camera treatment. Experimental game lighting is not the default. The preserved #159 checkpoint is `c9825e08b9dcb574504f1fbce9e70b627810291e`; the unretouched playtest compatibility checkpoint is #160. RC #127 is separate and unchanged.

1. On a Mac with Node.js LTS, download or check out this branch, then open **Start Wi-Fi.command** from its extracted directory. If macOS asks, use Finder's **Open With → Terminal** for this known project file. The launcher normally opens the Mac’s Wi-Fi address; keep the terminal window open. For the optional light comparison below, open the separate loopback address in Safari instead.
2. Open Free Play. Walk and run in the same corridor, crouch stationary and while moving, grab furniture on two faces, then open and close one door. Try reduced motion without changing other graphics settings.
3. A second device uses the address or invite QR from the LAN window on the **same Wi‑Fi**, not the host's localhost address. Create a supported network mode, join from the second device, then compare the two views and test a release on disconnect. Do not use a public Worker for this branch's acceptance.
4. On the weak laptop repeat the route on Potato and note device/browser, loading times and recurring frame intervals. A SwiftShader screenshot, a test pass, or unchanged draw calls are not physical FPS evidence.

Recorded checks: two real rendered Chromium LAN clients reached School Chaos, observed crouch / return to idle / jump / landing, and three controlled WebAudio cases passed. Neither is physical-device gameplay acceptance. [Stairs, turning and carry rig handoff](NIGHT_SHIFT_RIG_HANDOFF.md).

**Optional local lighting comparison, off by default.** On the Mac running the server, open `http://127.0.0.1:4682/?schoolLightLab=locker-baked#play` in Safari (use the launcher’s port if it differs). The Wi-Fi IP that opens automatically will not activate this flag. Keep Low (not Potato), start Solo Free Play and look down the second-floor narrow passage between opposing locker banks. Reload `http://127.0.0.1:4682/#play` for stock lighting. Compare from the same spot with the same settings. The light fades on fixed world surfaces rather than switching as you pass the bounds; this is not a finished material, window or character-lighting change. The same branch also contains experimental `baseline`, `fluorescent`, `liminal`, `analog` and open-hall `baked` selectors for reproducibility, not recommended defaults. They do not apply to normal network play. See [geometry, measurements and limits](LOCKER_BAKED_PROBE.md).

### Короткий маршрут на Mac

1. Открой **Start Wi-Fi.command**, оставь окно сервера открытым. Включи и выключи гул на главном экране: звук должен плавно затихнуть. В игре проверь шаги, бег, приседание и звуки двери.
2. Для света открой в Safari адрес с **127.0.0.1** выше, выбери **Low → Solo → Свободная игра**. Сравни один и тот же ракурс коридора со шкафчиками, не меняя настройки.
3. Для игры вдвоём вернись на обычную страницу. Создай LAN-комнату на Mac, на втором устройстве в той же сети открой ссылку или QR комнаты. Адрес **127.0.0.1** на втором устройстве не подходит.
