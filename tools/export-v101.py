"""Export the v101 public game scene, excluding source photographs and floor plans.

Run Blender in background with NIS_v101.blend and -P tools/export-v101.py -- OUT.glb.
Only the in-memory scene is changed.
"""
from pathlib import Path
import bpy

bpy.context.window.scene = bpy.data.scenes["NIS Files • ARG + Ardan F2"]
for obj in bpy.context.scene.objects:
    if any(col.name.startswith("101  |  07   Схема") for col in obj.users_collection):
        obj.hide_render = True

# Some panels use crops of packed reference photographs. Keep their geometry
# and game materials, but remove the photographs before producing the GLB.
for image in list(bpy.data.images):
    if image.name.upper().startswith("IMG_") or image.name.startswith("Ardan "):
        bpy.data.images.remove(image, do_unlink=True)

script = Path(__file__).with_name("export_scene.py")
exec(compile(script.read_bytes(), str(script), "exec"), {"__file__": str(script)})
