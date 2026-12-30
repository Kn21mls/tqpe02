"""Small distant previews for the v108 texture stream (Pillow; the outputs are committed).

    python tools/make-v108-mips.py

Run after tools/build-v108-map.mjs. The site build only reads and verifies them.
"""
import hashlib
import io
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from struct import unpack_from

from PIL import Image

root = Path(__file__).resolve().parent.parent
site, out = root / "dist/room-305", root / "preview-assets/v108-stream"
geometry = json.loads((site / "school-v108.json").read_text(encoding="utf8"))["geometry"]
source = (site / geometry["url"]).read_bytes()
if hashlib.sha256(source).hexdigest() != geometry["sha256"]:
    raise SystemExit("Unexpected source geometry")
size, = unpack_from("<I", source, 12)
gltf, binary = json.loads(source[20:20 + size]), memoryview(source)[28 + size:]

# The same rule as preservedImages() in build-map-stream.mjs: only the colour of
# an opaque surface may start small.
keep = set()


def visit(value, allowed):
    for name, entry in value.items():
        if name.endswith("Texture") and isinstance(entry, dict) and "index" in entry:
            if not allowed or name != "baseColorTexture":
                keep.add(gltf["textures"][entry["index"]]["source"])
        elif isinstance(entry, dict):
            visit(entry, allowed)


for material in gltf["materials"]:
    visit(material, material.get("alphaMode", "OPAQUE") == "OPAQUE")


def shrink(image):
    view = gltf["bufferViews"][image["bufferView"]]
    start = view.get("byteOffset", 0)
    data = bytes(binary[start:start + view["byteLength"]])
    digest = hashlib.sha256(data).hexdigest()
    with Image.open(io.BytesIO(data)) as original:
        alpha = "A" in original.getbands() or "transparency" in original.info
        scale = min(1, 128 / max(original.size))
        small = tuple(max(1, int(side * scale + .5)) for side in original.size)
        preview = original.convert("RGBA" if alpha else "RGB").resize(small, Image.Resampling.LANCZOS)
        packed = io.BytesIO()
        preview.save(packed, "PNG", optimize=True)
        packed = packed.getvalue()
        return digest, packed, {"sha256": hashlib.sha256(packed).hexdigest(), "bytes": len(packed), "width": small[0], "height": small[1],
                                "sourceWidth": original.width, "sourceHeight": original.height, "alpha": alpha}


out.mkdir(parents=True, exist_ok=True)
with ThreadPoolExecutor(6) as pool:
    made = {digest: (packed, facts) for digest, packed, facts in pool.map(shrink, [image for i, image in enumerate(gltf["images"]) if i not in keep])}
for old in out.glob("mip-*"):
    old.unlink()
for digest, (packed, _) in made.items():
    (out / f"mip-{digest[:24]}.png").write_bytes(packed)
index = {"version": 1, "sourceSha256": geometry["sha256"], "images": {digest: made[digest][1] for digest in sorted(made)}}
(out / "mips.json").write_bytes((json.dumps(index, indent=2) + "\n").encode())
print("Prepared", len(made), "mips:", sum(facts["bytes"] for _, facts in made.values()), "bytes")
