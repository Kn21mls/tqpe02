"""Turn rendered frames into the menu's film and stills.

  python3 tools/menu-film/pack.py FRAMES_DIR CARDS_DIR [QUALITY]

Writes dist/landing/: flight-<sha>.bin (see landing-flight.js for the layout),
corridor.webp, corridor-fault.webp, watch-1..5.webp and one picture per mode, then points
landing.js at the new film. Needs cwebp.
"""
import hashlib
import pathlib
import re
import struct
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

from flight_times import arrival, film_times

frames, cards = map(pathlib.Path, sys.argv[1:3])
quality = sys.argv[3] if len(sys.argv) > 3 else '58'
root = pathlib.Path(__file__).resolve().parents[2]
out = root / 'dist' / 'landing'
out.mkdir(exist_ok=True)


def webp(source, q, *options):
    return subprocess.run(['cwebp', '-quiet', '-q', str(q), '-m', '6', '-sharp_yuv', *options, str(source), '-o', '-'],
                          check=True, capture_output=True).stdout


times = film_times()
missing = [i for i in range(len(times)) if not (frames / f'{i:04d}.png').exists()]
if missing:
    sys.exit(f'Frames still to render: {missing}')
with ThreadPoolExecutor(4) as pool:
    images = list(pool.map(lambda i: webp(frames / f'{i:04d}.png', quality), range(len(times))))
width, height = struct.unpack('>II', (frames / '0000.png').read_bytes()[16:24])
film = b'NISF' + struct.pack('<III', len(times), width, height)
order = arrival(times)
film += b''.join(struct.pack('<fI', times[i], len(images[i])) for i in order) + b''.join(images[i] for i in order)
name = f'flight-{hashlib.sha256(film).hexdigest()[:16]}.bin'
for old in out.glob('flight-*.bin'):
    old.unlink()
(out / name).write_bytes(film)
(out / 'corridor.webp').write_bytes(webp(frames / '0000.png', 80))
(out / 'corridor-fault.webp').write_bytes(webp(frames / 'fault0.00.png', 74))
for still in frames.glob('watch-?.png'):
    (out / f'{still.stem}.webp').write_bytes(webp(still, 74))
# Card pictures are small: two of them come closer to what matters.
closer = {'mode-hunt': (174, 150, 600, 425), 'mode-chaos': (100, 0, 820, 580)}
for card in cards.glob('mode-*.png'):
    crop = ['-crop', *map(str, closer[card.stem])] if card.stem in closer else []
    (out / f'{card.stem}.webp').write_bytes(webp(card, 72, *crop, '-resize', '480', '340'))
script = root / 'landing.js'
script.write_text(re.sub(r"/landing/flight-[0-9a-f]{16}\.bin", '/landing/' + name, script.read_text()))
print(name, f'{len(film) / 1e6:.2f} MB,', len(times), 'frames,', f'{width}x{height}')
