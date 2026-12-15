"""Builds the NIS student: a low-poly skinned character with an armature and animation clips.

    blender -b -P tools/student/build_student.py -- build/student

    node tools/student/pack_student.mjs build/student/student.glb

Blender writes <out>/student.glb and preview PNGs; pass --no-preview after the output path for export only. The character faces +Y in Blender, which the glTF
exporter turns into -Z, the game's forward. Heights are metres: eye at 1.62, top of hair 1.76.
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = Path(next((arg for arg in ARGS if not arg.startswith("--")), "build/student")).resolve()
PREVIEW = "--no-preview" not in ARGS
OUT.mkdir(parents=True, exist_ok=True)

# ---- clean scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 24

def material(name, colour, rough=.85):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    node = mat.node_tree.nodes["Principled BSDF"]
    node.inputs["Base Color"].default_value = colour
    node.inputs["Roughness"].default_value = rough
    mat.diffuse_color = colour
    return mat


# Linear base colours. Small details use the Col attribute instead of extra materials.
MATS = {name: material(name, (*colour, 1)) for name,colour in {
    "jacket": (.014,.027,.058), "shirt": (1,1,1), "tie": (1,1,1),
    "trousers": (.013,.021,.038), "shoes": (.018,.019,.023),
    "skin": (.68,.38,.24), "face": (.68,.38,.24), "hair": (.037,.022,.016),
    "features": (1,1,1), "badge": (1,1,1)
}.items()}
SLOT = {name: i for i, name in enumerate(MATS)}

# ---- geometry: each part is (bmesh pieces, material, deform hint)
mesh = bpy.data.meshes.new("StudentMesh")
body = bpy.data.objects.new("Student", mesh)
bpy.context.collection.objects.link(body)
for mat in MATS.values():
    mesh.materials.append(mat)
bm = bmesh.new()
tag_layer = bm.verts.layers.int.new("tag")
TAGS = []
CURRENT = [0]


def part(tag):
    if tag not in TAGS:
        TAGS.append(tag)
    CURRENT[0] = TAGS.index(tag)


exec(Path(__file__).with_name("uniform.py").read_text())
bm.to_mesh(mesh)
bm.free()
mesh.color_attributes.active_color = mesh.color_attributes["Col"]
mesh.color_attributes.render_color_index = 0

# ---- armature. Bones point up (or down the limbs); names follow common rigs.
arm_data = bpy.data.armatures.new("StudentRig")
rig = bpy.data.objects.new("StudentRig", arm_data)
bpy.context.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
BONES = {}


def bone(name, head, tail, parent=None):
    b = arm_data.edit_bones.new(name)
    b.head, b.tail = Vector(head), Vector(tail)
    if parent:
        b.parent = arm_data.edit_bones[parent]
    BONES[name] = (Vector(head), Vector(tail))
    return b


bone("hips", (0, 0, .95), (0, 0, 1.08))
bone("spine", (0, 0, 1.08), (0, 0, 1.25), "hips")
bone("chest", (0, 0, 1.25), (0, 0, 1.45), "spine")
bone("neck", (0, 0, 1.45), (0, 0, 1.57), "chest")
bone("head", (0, 0, 1.57), (0, 0, 1.74), "neck")
for s, side in ((-1, "R"), (1, "L")):
    bone(f"shoulder.{side}", (0, 0, 1.43), (s * .19, 0, 1.43), "chest")
    bone(f"upper_arm.{side}", (s * .225, 0, 1.43), (s * .225, 0, 1.13), f"shoulder.{side}")
    bone(f"forearm.{side}", (s * .225, 0, 1.13), (s * .225, 0, .87), f"upper_arm.{side}")
    bone(f"hand.{side}", (s * .225, 0, .87), (s * .225, 0, .74), f"forearm.{side}")
    bone(f"thigh.{side}", (s * .095, 0, .93), (s * .095, 0, .50), "hips")
    bone(f"shin.{side}", (s * .095, 0, .50), (s * .095, 0, .09), f"thigh.{side}")
    bone(f"foot.{side}", (s * .095, 0, .09), (s * .095, .17, .04), f"shin.{side}")
bpy.ops.object.mode_set(mode="OBJECT")

# ---- skin: weights by body region, blended across the joints
def ramp(v, lo, hi):
    t = max(0.0, min(1.0, (v - lo) / (hi - lo)))
    return t * t * (3 - 2 * t)


def weights_for(tag, p):
    z = p.z
    kind, _, side = tag.partition(".")
    w = {}
    if kind == "head":
        return {"head": 1.0}
    if kind == "neck":
        k = ramp(z, 1.5, 1.57)
        return {"head": k, "neck": 1 - k}
    if kind == "torso":
        if z > 1.25:
            k = ramp(z, 1.2, 1.3)
            return {"chest": k, "spine": 1 - k}
        k = ramp(z, 1.08, 1.2)
        return {"spine": k, "hips": 1 - k}
    if kind == "pelvis":
        k = ramp(z, .98, 1.1)
        return {"hips": 1 - k * .5, "spine": k * .5}
    if kind == "leg":
        k = ramp(z, .46, .56)           # knee: thigh above, shin below
        w = {f"thigh.{side}": k, f"shin.{side}": 1 - k}
        hip = ramp(z, .84, .95)         # the top of the thigh softens into the pelvis
        w = {n: v * (1 - hip * .45) for n, v in w.items()}
        w["hips"] = hip * .45
        return w
    if kind == "shoe":
        return {f"foot.{side}": 1.0}
    if kind == "sleeve":
        k = ramp(z, 1.07, 1.19)         # elbow: upper arm above, forearm below
        shoulder = ramp(z, 1.39, 1.47) * (1-ramp(abs(p.x), .16, .24))
        return {f"upper_arm.{side}": k-shoulder, f"forearm.{side}": 1-k, "chest": shoulder}
    if kind == "hand":
        return {f"hand.{side}": 1.0}
    return {"hips": 1.0}


tag_attr = mesh.attributes["tag"].data
for name in BONES:
    body.vertex_groups.new(name=name)
for vert in mesh.vertices:
    w = weights_for(TAGS[tag_attr[vert.index].value], vert.co)
    w = {n: v for n, v in w.items() if v > 1e-4} or {"hips": 1.0}
    top = sorted(w.items(), key=lambda item: -item[1])[:4]
    total = sum(v for _, v in top)
    for n, v in top:
        body.vertex_groups[n].add([vert.index], v / total, "REPLACE")
body.parent = rig
mod = body.modifiers.new("Armature", "ARMATURE")
mod.object = rig

# ---- preview setup (Workbench). The rest pose is rendered before any clip exists.
scene.render.engine = "BLENDER_WORKBENCH"
scene.display.shading.light = "STUDIO"
scene.display.shading.color_type = "MATERIAL"
scene.world = bpy.data.worlds.new("w")
scene.world.use_nodes = False
scene.world.color = (0.3, 0.33, 0.37)
cam_data = bpy.data.cameras.new("cam")
cam_data.type = "ORTHO"
cam_data.ortho_scale = 2.1
cam = bpy.data.objects.new("cam", cam_data)
bpy.context.collection.objects.link(cam)
scene.camera = cam


def shoot(path, view, size=(420, 640)):
    scene.render.resolution_x, scene.render.resolution_y = size
    # the character faces +Y: the camera looks at it from +Y (front), +X (its left) or a diagonal
    spots = {"front": ((0, 6, .9), (math.pi / 2, 0, math.pi)), "side": ((6, 0, .9), (math.pi / 2, 0, math.pi / 2)),
             "quarter": ((4.2, 4.2, .9), (math.pi / 2, 0, math.radians(135)))}
    cam.location, cam.rotation_euler = spots[view][0], spots[view][1]
    scene.render.filepath = str(OUT / path)
    bpy.ops.render.render(write_still=True)


if PREVIEW:
    for view in ("front", "side", "quarter"):
        shoot(f"preview_{view}.png", view)
bpy.ops.object.select_all(action="DESELECT")
rig.select_set(True); body.select_set(True)
bpy.context.view_layer.objects.active = rig
exec(Path(__file__).with_name("clips.py").read_text())
