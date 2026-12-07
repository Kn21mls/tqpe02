import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter


def encode_fixtures(source, destination):
    heights = [3.0, 6.6, 6.8, 7.9, 9.35, 11.0]
    width, height = 640, 480
    panels = [Image.new("L", (width, height)) for _ in heights]
    drawers = [ImageDraw.Draw(panel) for panel in panels]
    for polygon in json.loads((source / "night-fixtures.json").read_text(encoding="utf-8")):
        elevation = sum(point[2] for point in polygon) / len(polygon)
        layer = min(range(len(heights)), key=lambda i: abs(elevation - heights[i]))
        drawers[layer].polygon([((x - 4) * 5, -y * 5) for x, y, _ in polygon], fill=255)
    atlas = Image.new("RGB", (width * 3, height * 2))
    for index, panel in enumerate(panels):
        blurred = panel.filter(ImageFilter.GaussianBlur(2.2))
        atlas.paste(Image.merge("RGB", (panel, blurred, blurred)),
                    (index % 3 * width, index // 3 * height))
    atlas.save(destination / "night-panels.png", optimize=True)


if __name__ == "__main__":
    encode_fixtures(*(Path(arg) for arg in sys.argv[1:]))
