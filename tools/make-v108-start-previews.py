"""The small pictures of the first seconds (Pillow; the outputs are committed).

    python tools/make-v108-start-previews.py

Run after `npm run build`: it reads the core of the texture stream. The site
build only reads the results, so it stays deterministic and dependency free.
"""
import hashlib
import io
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from struct import unpack_from

from PIL import Image

root = Path(__file__).resolve().parent.parent
site, out = root / "dist/room-305", root / "preview-assets/v108-start"
pin = json.loads((site / "school-v108.json").read_text(encoding="utf8"))["geometry"]["sha256"][:16]
core = next((site / f"maps/stream-{pin}").glob("core-*.glb")).read_bytes()
size, = unpack_from("<I", core, 12)
gltf, binary = json.loads(core[20:20 + size]), core[28 + size:]
out.mkdir(parents=True, exist_ok=True)


def save(job):
    source, name, limit, quality = job
    with Image.open(source) as image:
        image = image.convert("RGBA" if "A" in image.getbands() or "transparency" in image.info else "RGB")
        if limit < image.width:
            image = image.resize((limit, max(1, round(image.height * limit / image.width))), Image.Resampling.BOX)
        image.save(out / name, "WEBP", quality=quality, alpha_quality=90, method=6)
    return name


jobs = []
for image in gltf["images"]:
    view = gltf["bufferViews"][image["bufferView"]]
    data = binary[view.get("byteOffset", 0):view.get("byteOffset", 0) + view["byteLength"]]
    jobs.append((io.BytesIO(data), f"image-{hashlib.sha256(data).hexdigest()[:24]}.webp", 256 if "values_panel" in image.get("name", "") else 96, 70))
for level in ("f1", "f2", "f3"):
    jobs.append((site / f"v108/floor-light-{level}.png", f"floor-light-{level}.webp", 400, 86))
jobs.append((site / "v108/night-panels.png", "night-panels.webp", 960, 80))
for file in sorted(site.glob("albedo-*.jpg")):
    jobs.append((file, file.stem + ".webp", 256, 62))
for file in sorted((site / "v91").glob("*.webp")):
    jobs.append((file, "v91-" + file.name, 256, 58))
with ThreadPoolExecutor(6) as pool:
    names = set(pool.map(save, jobs))
for old in out.glob("*.webp"):
    if old.name not in names:
        old.unlink()
print("Start previews", len(names), "files", sum((out / name).stat().st_size for name in names), "bytes")
