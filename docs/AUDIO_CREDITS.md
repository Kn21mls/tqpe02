# Audio credits / Звуки NIS Files

This register identifies the material actually loaded by the browser build. Do not include unselected auditions or redistribute their source packs as part of the site.

## Existing supplied assets

- `dist/audio/foley.mp3`: Kenney, [Impact Sounds](https://kenney.nl/assets/impact-sounds) and [RPG Audio](https://kenney.nl/assets/rpg-audio), CC0 1.0. The browser clip bank combines 32 short processed variants in a single mono MP3. See `tools/bake-school-foley.py` for recipe and `docs/GOAL_PROGRESS.md` for earlier source-copy references. The procedural fallback remains bundled.
- `dist/audio/transport.mp3`: Alan / Filmshine’s Tapes, two sample cuts from `Play-2.mp3` in [15+ SFX For Analog Horror](https://www.youtube.com/watch?v=sL6RcUPyJ7A), filtered and level-capped. Inherited attribution and author permission are recorded in `docs/GOAL_PROGRESS.md` (source archive READ ME). No new redistribution rights are asserted or needed to keep the existing file in this local review.

## Added to Audio Night review

- `dist/audio/after-hours-air-109c39ab.mp3` (20,996 bytes, SHA-256 `109c39ab35087824082ed272dcc43e7efac72c0a91d68bd60d4f4cc08541f3a6`): LEGIT Audio, [The Shop](https://opengameart.org/content/the-shop), recording `02 - LEGIT Audio - TheShopCollection_convenience_store_drinks_fridge_drone_2.mp3` from the author's [free MP3 release](https://opengameart.org/sites/default/files/legit_audio_-_the_shop_free_sfx_mp3.zip). [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) for those files only; this does not describe the full commercial set. Original clip SHA-256 `f7bda818ccc8d828fcf2848f9067d6744d80c43a585bd5049f571c5c3013410c`. Selected the quiet 4.06–8.48 s excerpt, converted to mono 24 kHz, filtered 38–1250 Hz, −8 dB, 0.32 s splice, MP3 40 kb/s. User-consented audio lazily fetches the app-hosted file; it plays as a soft, infrequent 4.10-second ventilation swell, not a continuous loop. An additional start/end fade is applied once at decode. Offline/decode failure skips this optional layer.
- The fixture ballast, starter and pursuit textures are original procedural Web Audio work, not sampled from the games or films named as references. No microphone, real player voice or screen capture is used by the game audio system.

## Psychological Horror V3 candidate

- `room-beat-foley.js` produces original short heel/scuff and metal contacts in code; `panel-contact-foley.js` produces the lid and switch contacts. Neither adds a download, an external sample, a recording or a new mixer.
- The Free return-to-place cue changes the **existing** lamp return only. Ordinary room sound, footsteps, controls, communications and authoritative hearing do not change because of a local cue.
- The Hunt cue reuses the existing threat bus and real audible strides. No video reference soundtrack, voice, photo or other source media is included.
