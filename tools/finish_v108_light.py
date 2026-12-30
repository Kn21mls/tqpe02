"""Encode the night light baked for Free Play. Needs nothing but Blender's own Python.

    blender -b --factory-startup --python-exit-code 2 -P tools/finish_v108_light.py -- build/v108-light dist/room-305/v108

Input: floor-irradiance.npy and night-fixtures.json of tools/bake_floor_cycles.py.
Output: the files of finish_floor_cycles.py (light only) and encode_night_panels.py.
"""
import json
import sys
from pathlib import Path

import bpy
import numpy as np

source, target = (Path(arg).resolve() for arg in sys.argv[sys.argv.index("--") + 1:][:2])
target.mkdir(parents=True, exist_ok=True)


def save(name, pixels):
    height, width, channels = pixels.shape
    image = bpy.data.images.new(name, width, height, alpha=channels == 4)
    image.colorspace_settings.name = "Non-Color"
    image.alpha_mode = "CHANNEL_PACKED" if channels == 4 else "NONE"
    data = np.ones((height, width, 4), np.float32)
    data[..., :channels] = np.round(np.clip(pixels[::-1], 0, 1) * 255) / 255
    image.pixels.foreach_set(data.ravel())
    image.file_format = "PNG"
    image.save(filepath=str(target / name))


def box(values):
    padded = np.pad(values, ((1, 1), (1, 1)) + ((0, 0),) * (values.ndim - 2))
    return sum(padded[1 + y:padded.shape[0] - 1 + y, 1 + x:padded.shape[1] - 1 + x] for y in (-1, 0, 1) for x in (-1, 0, 1)) / 9


light = np.load(source / "floor-irradiance.npy")
# Same brightness as the light the game was tuned with: match the middle of the lit floors.
shared = json.loads((target.parent / "floor-irradiance.json").read_text())
middles = []
for level in (1, 2, 3):
    image = bpy.data.images.load(str(target.parent / f"floor-light-f{level}.png"))
    image.colorspace_settings.name = "Non-Color"
    old = np.empty(len(image.pixels), np.float32)
    image.pixels.foreach_get(old)
    old = old.reshape(-1, 4)
    old = old[old[:, 3] > .9][:, :3] ** 2 * shared["max"]
    new = light[level - 1][~np.isnan(light[level - 1][..., 0])]
    new = new[new.mean(-1) > .02]             # Old floors under the new ones never see a lamp.
    middles.append((float(np.median(old.mean(-1))), float(np.median(new.mean(-1))), len(new)))
    print(f"floor {level}: shared light {middles[-1][0]:.3f}, new {middles[-1][1]:.3f}, {len(new)} pixels")
# The second floor is the one both schools share room by room; the first had no walls before.
gain = middles[1][0] / max(middles[1][1], 1e-6)
print(f"gain {gain:.3f}")
light *= gain
top = float(np.nanpercentile(light, 99.7)) * 1.25
for level in range(3):
    mask = ~np.isnan(light[level][..., 0])
    coded = np.sqrt(np.clip(np.nan_to_num(light[level]) / top, 0, 1))
    grown = mask.astype(np.float32)
    for _ in range(3):                        # A few pixels past the walls, so filtering never pulls in black.
        near = box(grown)
        spread = box(coded * grown[..., None]) / np.maximum(near, 1e-4)[..., None]
        coded = np.where(grown[..., None] > 0, coded, np.where(near[..., None] > 0, spread, 0))
        grown = np.maximum(grown, near > 0)
    save(f"floor-light-f{level + 1}.png", np.dstack([coded, mask.astype(np.float32)]))
(target / "floor-irradiance.json").write_text(json.dumps({"max": round(top, 4), "albedo": shared["albedo"]}), encoding="utf-8")

heights, width, height = [3.0, 6.6, 6.8, 7.9, 9.35, 11.0], 640, 480
panels = np.zeros((6, height, width), np.float32)
used = [0] * 6
for polygon in json.loads((source / "night-fixtures.json").read_text(encoding="utf-8")):
    points = np.array([((x - 4) * 5, -y * 5) for x, y, _ in polygon])
    layer = int(np.argmin([abs(sum(p[2] for p in polygon) / len(polygon) - h) for h in heights]))
    used[layer] += 1
    low = np.maximum(np.floor(points.min(0)).astype(int) - 1, 0)
    high = np.minimum(np.ceil(points.max(0)).astype(int) + 2, (width, height))
    if (high <= low).any():
        continue
    gx, gy = np.meshgrid(np.arange(low[0], high[0]), np.arange(low[1], high[1]))
    ahead = np.roll(points, -1, 0) - points
    turn = np.sign(np.sum(points[:, 0] * np.roll(points[:, 1], -1) - np.roll(points[:, 0], -1) * points[:, 1])) or 1
    inside = np.ones(gx.shape, bool)
    for (x, y), (dx, dy) in zip(points, ahead):
        length = max(np.hypot(dx, dy), 1e-6)
        inside &= turn * (dx * (gy - y) - dy * (gx - x)) / length > -.5
    panels[layer, low[1]:high[1], low[0]:high[0]][inside] = 1
print("fixtures by height:", dict(zip(heights, used)))
kernel = np.exp(-np.arange(-7, 8) ** 2 / (2 * 2.2 ** 2))
kernel /= kernel.sum()
atlas = np.zeros((height * 2, width * 3, 3), np.float32)
for index, panel in enumerate(panels):
    blurred = np.apply_along_axis(np.convolve, 1, np.apply_along_axis(np.convolve, 0, panel, kernel, "same"), kernel, "same")
    top_row, left = index // 3 * height, index % 3 * width
    atlas[top_row:top_row + height, left:left + width] = np.dstack([panel, blurred, blurred])
save("night-panels.png", atlas)
print("max", round(top, 3))
