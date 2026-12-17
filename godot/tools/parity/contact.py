"""Compact visual QA previews in CI. Full resolution PNGs live in the artifact."""
from PIL import Image
from pathlib import Path
import base64
import io

for path in sorted(Path('build/godot/parity').glob('*/*.png')):
    image = Image.open(path).convert('RGB')
    image.thumbnail((320,180))
    stream = io.BytesIO()
    image.save(stream, 'JPEG', quality=82)
    print('PREVIEW', path.parent.name, path.stem, base64.b64encode(stream.getvalue()).decode())
