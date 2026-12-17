"""Compact visual QA previews in CI. Full resolution PNGs live in the artifact."""
from PIL import Image
from pathlib import Path
import base64
import io
import sys

for path in sorted(Path('build/godot/parity').glob((sys.argv[1] if len(sys.argv) > 1 else '*')+'/*.png')):
    image = Image.open(path).convert('RGB')
    image.thumbnail((320,180))
    stream = io.BytesIO()
    image.save(stream, 'JPEG', quality=82)
    print('PREVIEW', path.parent.name, path.stem, base64.b64encode(stream.getvalue()).decode())
