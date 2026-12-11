"""Builds the NIS student: a low-poly skinned character with an armature and animation clips.

    blender -b -P tools/student/build_student.py -- build/student

Writes <out>/student.glb and preview PNGs; pass --no-preview after the output path for export only. The character faces +Y in Blender, which the glTF
exporter turns into -Z, the game's forward. Heights are metres: eye at 1.62, top of head 1.72.
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = Path(next((arg for arg in ARGS if not arg.startswith("--")), "build/student")).resolve()
PREVIEW = "--no-preview" not in ARGS
OUT.mkdir(parents=True, exist_ok=True)

# ---- clean scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 24

NAVY, WHITE, BURGUNDY = (0.045, 0.07, 0.14, 1), (0.9, 0.9, 0.88, 1), (0.42, 0.06, 0.12, 1)
TROUSERS, SHOES, SKIN, HAIR = (0.05, 0.06, 0.09, 1), (0.08, 0.08, 0.09, 1), (0.62, 0.42, 0.31, 1), (0.1, 0.07, 0.06, 1)
GOLD = (0.78, 0.62, 0.28, 1)


def material(name, colour, rough=.85):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    node = mat.node_tree.nodes["Principled BSDF"]
    node.inputs["Base Color"].default_value = colour
    node.inputs["Roughness"].default_value = rough
    mat.diffuse_color = colour
    return mat


MATS = {n: material(n, c) for n, c in [("jacket", NAVY), ("shirt", WHITE), ("tie", BURGUNDY), ("trousers", TROUSERS),
                                        ("shoes", SHOES), ("skin", SKIN), ("hair", HAIR), ("badge", GOLD)]}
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



def finish(geom_faces, mat):
    for face in geom_faces:
        face.material_index = SLOT[mat]
        face.smooth = True
        for vert in face.verts:
            vert[tag_layer] = CURRENT[0]


def box(centre, size, mat, bevel=0.012, taper=None):
    result = bmesh.ops.create_cube(bm, size=1.0)
    verts = result["verts"]
    for v in verts:
        v.co.x *= size[0]; v.co.y *= size[1]; v.co.z *= size[2]
        if taper:   # (top scale x, top scale y) applied by height
            t = (v.co.z / size[2] + .5)
            v.co.x *= 1 + (taper[0] - 1) * t; v.co.y *= 1 + (taper[1] - 1) * t
        v.co += Vector(centre)
    faces = list({f for v in verts for f in v.link_faces})
    edges = list({e for v in verts for e in v.link_edges})
    if bevel:
        res = bmesh.ops.bevel(bm, geom=verts + edges + faces, offset=bevel, segments=1, affect="EDGES")
        faces = [g for g in res["faces"]] + faces
    finish([f for f in bm.faces if f.index == -1 or f.material_index == 0 and f in faces or f in faces], mat)


def cylinder(p0, p1, r0, r1, mat, segments=10, cap=True):
    p0, p1 = Vector(p0), Vector(p1)
    direction = (p1 - p0)
    length = direction.length
    result = bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=segments, radius1=r0, radius2=r1, depth=length)
    verts = result["verts"]
    rotation = Vector((0, 0, 1)).rotation_difference(direction.normalized()).to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation((p0 + p1) / 2) @ rotation, verts=verts)
    finish(list({f for v in verts for f in v.link_faces}), mat)


def ellipsoid(centre, radii, mat, u=12, v=8):
    result = bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=1.0)
    for vert in result["verts"]:
        vert.co.x *= radii[0]; vert.co.y *= radii[1]; vert.co.z *= radii[2]
        vert.co += Vector(centre)
    finish(list({f for vert in result["verts"] for f in vert.link_faces}), mat)


# torso: tapered jacket, shirt front, tie, collar, badge
part("torso")
box((0, 0, 1.24), (.37, .22, .52), "jacket", .03, taper=(1.12, 1.0))
box((0, .108, 1.30), (.11, .012, .30), "shirt", .004)
box((0, .116, 1.28), (.04, .012, .26), "tie", .003)
box((0, .12, 1.43), (.058, .02, .045), "tie", .004)
box((0, .0, 1.485), (.15, .13, .035), "shirt", .01)
box((-.11, .112, 1.36), (.05, .01, .045), "badge", .003)
part("pelvis")
box((0, 0, .98), (.35, .21, .16), "jacket", .03)
box((0, 0, .93), (.34, .21, .15), "trousers", .03)
for side in (-1, 1):
    n = "L" if side > 0 else "R"
    x = side * .095
    part(f"leg.{n}")
    cylinder((x, 0, .90), (x, 0, .50), .082, .066, "trousers")
    cylinder((x, 0, .50), (x, 0, .075), .066, .05, "trousers")
    part(f"shoe.{n}")
    box((x, .045, .04), (.095, .26, .085), "shoes", .018)
    ellipsoid((x, .13, .05), (.047, .075, .04), "shoes", 8, 6)
    ax = side * .225
    part(f"shoulder.{n}")
    ellipsoid((ax, 0, 1.425), (.07, .07, .06), "jacket", 8, 6)
    part(f"sleeve.{n}")
    cylinder((ax, 0, 1.41), (ax, 0, 1.13), .056, .047, "jacket", 8)
    cylinder((ax, 0, 1.13), (ax, 0, .87), .047, .04, "jacket", 8)
    cylinder((ax, 0, .875), (ax, 0, .84), .042, .042, "shirt", 8)
    part(f"hand.{n}")
    ellipsoid((ax, .005, .775), (.036, .026, .065), "skin", 8, 6)
# neck and head
part("neck")
cylinder((0, 0, 1.49), (0, 0, 1.57), .045, .042, "skin", 8)
part("head")
ellipsoid((0, .005, 1.64), (.092, .1, .115), "skin", 14, 10)
ellipsoid((0, -.012, 1.685), (.098, .108, .082), "hair", 14, 8)
ellipsoid((0, -.055, 1.62), (.09, .07, .09), "hair", 10, 7)
ellipsoid((-.034, .092, 1.645), (.011, .008, .008), "hair", 6, 4)
ellipsoid((.034, .092, 1.645), (.011, .008, .008), "hair", 6, 4)
ellipsoid((0, .1, 1.61), (.012, .016, .014), "skin", 6, 4)
bm.to_mesh(mesh)
bm.free()
for poly in mesh.polygons:
    poly.use_smooth = True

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
    if kind == "shoulder":
        return {f"upper_arm.{side}": .75, "chest": .25}
    if kind == "sleeve":
        k = ramp(z, 1.07, 1.19)         # elbow: upper arm above, forearm below
        wrist = ramp(z, .84, .9)
        return {f"upper_arm.{side}": k, f"forearm.{side}": (1 - k) * wrist, f"hand.{side}": (1 - k) * (1 - wrist) * .6, **({f"forearm.{side}": (1 - k) * wrist + (1 - k) * (1 - wrist) * .4} if False else {})}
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
exec(open(Path(__file__).with_name("clips.py")).read())
