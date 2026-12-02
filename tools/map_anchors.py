"""Seed a copy of the legacy Blender scene or extract authored spawn markers."""
import json
import math
import re
import sys
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]


def to_blender(vector):
    x, y, z = vector
    return Vector((x, -z, y))


def to_gltf(vector):
    x, y, z = vector
    return [round(x, 6), round(z, 6), round(-y, 6)]


def seed(target):
    if target.suffix != ".blend" or target.exists():
        raise ValueError("Choose a new .blend output path")
    scene = bpy.context.scene
    if any("nis_spawn_id" in obj for obj in scene.objects):
        raise ValueError("This scene already contains spawn markers")
    manifest = json.loads((ROOT / "dist/school-map.json").read_text(encoding="utf-8"))
    collection = bpy.data.collections.new("NIS Spawn Markers")
    scene.collection.children.link(collection)
    for spawn in manifest["spawns"]:
        marker = bpy.data.objects.new("spawn_" + spawn["id"], None)
        collection.objects.link(marker)
        marker.empty_display_type = "ARROWS"
        marker.empty_display_size = 0.6
        marker.location = to_blender(spawn["position"])
        marker.rotation_euler = to_blender(spawn["direction"]).to_track_quat("-Z", "Y").to_euler()
        marker["nis_spawn_id"] = spawn["id"]
        marker["nis_spawn_name"] = spawn["name"]
        marker.hide_render = True
    bpy.ops.wm.save_as_mainfile(filepath=str(target))


def export(target):
    markers = {}
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in bpy.context.scene.objects:
        if "nis_spawn_id" not in obj:
            continue
        spawn_id = obj["nis_spawn_id"]
        if (obj.type != "EMPTY" or not isinstance(spawn_id, str)
                or not re.fullmatch(r"[a-z][a-z0-9-]{0,63}", spawn_id) or spawn_id in markers):
            raise ValueError(f"Invalid or duplicate spawn ID {spawn_id!r} on {obj.name}")
        name = obj.get("nis_spawn_name")
        if not isinstance(name, str) or not name.strip():
            raise ValueError(f"Missing nis_spawn_name on {obj.name}")
        transform = obj.evaluated_get(depsgraph).matrix_world
        position = transform.translation
        direction = transform.to_quaternion() @ Vector((0, 0, -1))
        if not all(math.isfinite(value) for value in (*position, *direction)):
            raise ValueError(f"Invalid world transform on {obj.name}")
        markers[spawn_id] = {
            "id": spawn_id,
            "name": name,
            "position": to_gltf(position),
            "direction": to_gltf(direction),
        }
    if not markers:
        raise ValueError("Scene contains no NIS spawn markers. Seed a copy or add markers in Blender.")
    # Retain the existing order so bot distribution and the suggestions list stay stable.
    previous = json.loads((ROOT / "dist/school-map.json").read_text(encoding="utf-8"))
    ids = dict.fromkeys([*(spawn["id"] for spawn in previous["spawns"]), *sorted(markers)])
    spawns = [markers[spawn_id] for spawn_id in ids if spawn_id in markers]
    target.write_text(json.dumps(spawns, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def export_review(target):
    markers = {}
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in bpy.context.scene.objects:
        marker_id = obj.get("nis_id")
        if not isinstance(marker_id, str) or not (
            marker_id in {"room.305", "entry.305.main", "screen.305.board"}
            or marker_id.startswith("seat.305.")
        ):
            continue
        if obj.type != "EMPTY" or marker_id in markers:
            raise ValueError(f"Review anchor must be a unique Empty: {marker_id}")
        transform = obj.evaluated_get(depsgraph).matrix_world.copy()
        markers[marker_id] = obj, transform

    def anchor(marker_id):
        if marker_id not in markers:
            raise ValueError(f"Missing review anchor {marker_id}")
        _, transform = markers[marker_id]
        return {
            "id": marker_id,
            "position": to_gltf(transform.translation),
            "direction": to_gltf(transform.to_quaternion() @ Vector((0, 0, -1))),
        }

    room_id, screen_id = "room.305", "screen.305.board"
    anchor(room_id)
    _, room = markers[room_id]
    # The room Empty represents a local unit cube from -1 to +1 on each axis.
    extent = Vector(tuple(sum(abs(room[row][column]) for column in range(3)) for row in range(3)))
    ends = [to_gltf(room.translation - extent), to_gltf(room.translation + extent)]
    seats = [
        {**anchor(marker_id), "pose": markers[marker_id][0].get("nis_pose")}
        for marker_id in sorted(markers) if marker_id.startswith("seat.305.")
    ]
    if len(seats) < 4:
        raise ValueError("Room 305 needs at least four seat anchors")
    screen = anchor(screen_id)
    screen_object, _ = markers[screen_id]
    screen.update({"width": screen_object.get("nis_width"), "height": screen_object.get("nis_height")})
    review = {
        "roomId": room_id,
        "bounds": {"min": list(map(min, zip(*ends))), "max": list(map(max, zip(*ends)))},
        "entry": anchor("entry.305.main"),
        "seats": seats,
        "screen": screen,
    }
    target.write_text(json.dumps(review, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")


command, path = sys.argv[sys.argv.index("--") + 1:]
target = Path(path).resolve()
if command == "seed":
    seed(target)
elif command == "export":
    export(target)
elif command == "export-review":
    export_review(target)
else:
    raise ValueError("Expected seed, export or export-review")
