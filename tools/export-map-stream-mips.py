"""Regenerate pinned RC07 distant-view mips offline (Pillow 13)."""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
from struct import unpack_from

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "preview-assets/room-305-stream"
PIN = "dd9b24c8d628e0aac8775b1f3d6ed13881e957d46869c39babedc2abccd8f5da"


def exact_images(doc):
    keep = set()

    def visit(value, allow_mip):
        if not isinstance(value, dict):
            return
        for name, entry in value.items():
            if name.endswith("Texture") and isinstance(entry, dict) and "index" in entry:
                if not allow_mip or name != "baseColorTexture":
                    keep.add(doc["textures"][entry["index"]]["source"])
            else:
                visit(entry, allow_mip)

    for material in doc["materials"]:
        visit(material, material.get("alphaMode", "OPAQUE") == "OPAQUE")
    return keep


def main():
    from PIL import Image

    source = b"".join((ROOT / f"preview-assets/room-305/school.glb.part{i}").read_bytes()
                      for i in range(2))
    if sha256(source).hexdigest() != PIN:
        raise RuntimeError("Unexpected RC07 source geometry")
    size, = unpack_from("<I", source, 12)
    doc = json.loads(source[20:20 + size])
    data = memoryview(source)[28 + size:]
    keep = exact_images(doc)
    OUT.mkdir(parents=True, exist_ok=True)
    metadata = {}
    for i, entry in enumerate(doc["images"]):
        if i in keep:
            continue
        view = doc["bufferViews"][entry["bufferView"]]
        start = view.get("byteOffset", 0)
        asset = data[start:start + view["byteLength"]]
        digest = sha256(asset).hexdigest()
        with Image.open(BytesIO(asset)) as original:
            alpha = "A" in original.getbands() or "transparency" in original.info
            preview = original.convert("RGBA" if alpha else "RGB")
            preview.thumbnail((128, 128), Image.Resampling.LANCZOS)
            out = BytesIO()
            preview.save(out, format="PNG", optimize=True)
            encoded = out.getvalue()
            (OUT / f"mip-{digest[:24]}.png").write_bytes(encoded)
            metadata[digest] = {
                "sha256": sha256(encoded).hexdigest(),
                "bytes": len(encoded), "width": preview.width, "height": preview.height,
                "sourceWidth": original.width, "sourceHeight": original.height, "alpha": alpha,
            }
    index = {"version": 1, "sourceSha256": PIN, "images": dict(sorted(metadata.items()))}
    (OUT / "mips.json").write_text(json.dumps(index, indent=2) + "\n")
    print(f"Prepared {len(metadata)} mips: {sum(m['bytes'] for m in metadata.values()):,} bytes")


if __name__ == "__main__":
    main()
