# Wave 23: compatibility with the new menu

This separate playtest candidate preserves PR #159's `dist/index.html`, menu styles, menu modules and design documentation byte-for-byte. It applies to the Wave 22 gameplay baseline (#157). The one overlap in `app.js` retains the Wave 22 local room capability check and removes references to the report navigation already removed by #159. There is no new styling or menu behavior. Public Operators remains unavailable from the menu as designed; the independent Operators experiment is not included.

- 418/418 Node tests; map `6dc2485afc94`, browser build and reproducibility passed.
- Desktop Chromium/software WebGL: opened Play via the new menu, started Solo Free Play, reached the real school canvas, and exited back to the menu. No page exceptions.
- 390×720 viewport with mobile/touch emulation: opened Play, selected Free Play and reached its start control without page exceptions. Not a physical-phone gameplay test.
- This is separate from the ordinary Wave 23 playtest; no changes to main, the public Worker, the production site or RC #127.
